"""Atomic catalog mutation and compatibility over the real v2 socket (VS-229)."""
from __future__ import annotations

from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from voxarium_studio_remote.app import create_app
from voxarium_studio_remote.auth import hash_token, new_token
from voxarium_studio_remote.protocol import CATALOG_MUTATIONS_HEADER
from voxarium_studio_remote import store as remote_store
from voxarium_studio_remote.store import CatalogMutationError, Store


@pytest.fixture
def catalog(tmp_path):
    store = Store(tmp_path / "remote.db")
    token = new_token()
    user = store.create_user("Editor", hash_token(token))
    store.create_project("game", "Game")
    store.create_project("other", "Other")
    with TestClient(create_app(store=store)) as client:
        yield store, client, {"Authorization": f"Bearer {token}"}, user
    store.close()


@contextmanager
def session(client, headers, *, opt_in=True):
    if opt_in:
        headers = {**headers, CATALOG_MUTATIONS_HEADER: "1"}
    with client.websocket_connect("/api/v2/sync?space=game", headers=headers) as socket:
        hello = socket.receive_json()
        assert hello["t"] == "hello"
        assert set(hello) == {"t", "protocol", "user", "space", "seq"} | ({"catalog_mutations"} if opt_in else set())
        if opt_in:
            assert hello["catalog_mutations"] is True
        yield socket, hello


def receive(socket, kind):
    frame = socket.receive_json()
    while frame["t"] == "presence":
        frame = socket.receive_json()
    assert frame["t"] == kind, frame
    return frame


def command(hello, operation, path, **overrides):
    return {
        "t": "catalog_mutate", "scope": "game", "request": "r-1", "operation": operation,
        "path": path, "expected_epoch": hello["space"]["storage_epoch"], "expected_rev": hello["seq"],
        **overrides,
    }


def result(socket, seq, *, referrers=None):
    expected = {"t": "catalog_result", "request": "r-1", "ok": True, "seq": seq}
    if referrers is not None:
        expected["referrers"] = referrers
    assert receive(socket, "catalog_result") == expected


def refusal(socket, code):
    assert receive(socket, "catalog_result") == {"t": "catalog_result", "request": "r-1", "ok": False, "code": code}


def test_document_mutations_reach_author_legacy_peer_and_reconnect(catalog):
    store, client, headers, user = catalog
    assert "catalog_mutations" not in client.get("/api/v2/me", headers=headers).json()["capabilities"]
    text = "# Héllo\n\nBody\n"
    with session(client, headers) as (author, hello), session(client, headers, opt_in=False) as (old, _):
        author.send_json(command(hello, "create", "notes/a.md", content=text))
        change = receive(author, "change")
        assert receive(old, "change") == change
        assert (change["rev"], change["path"], change["content"], change["by"]["id"]) == (1, "notes/a.md", text, user.id)
        result(author, 1)

        author.send_json(command(hello, "move", "notes/a.md", target="archive/a.md", expected_rev=1))
        gone, moved = (receive(author, "change") for _ in range(2))
        assert [receive(old, "change") for _ in range(2)] == [gone, moved]
        assert (gone["rev"], gone["path"], gone["deleted"]) == (2, "notes/a.md", True)
        assert (moved["rev"], moved["path"], moved["content"], moved["hash"]) == (3, "archive/a.md", text, change["hash"])
        result(author, 3)
        snapshot = client.get("/api/v2/projects/game/snapshot", headers=headers).json()
        assert snapshot["snapshot"]["seq"] == 3
        assert [(d["path"], d["deleted"]) for d in snapshot["documents"]] == [
            ("archive/a.md", False), ("notes/a.md", True),
        ]
        # Old writes cannot resurrect or replace either side of the move from their old bases.
        old.send_json({"t": "put", "id": 1, "base_rev": 1, "path": "notes/a.md", "content": "late"})
        assert receive(old, "nack")["current"] == {"rev": 2, "deleted": True, "content": None, "hash": None}
        old.send_json({"t": "put", "id": 2, "base_rev": 0, "path": "archive/a.md", "content": "late"})
        assert receive(old, "nack")["current"]["rev"] == 3
        author.send_json(command(hello, "delete", "archive/a.md", expected_rev=1))
        refusal(author, "snapshot_changed")
        assert store.seq("game") == 3

    with session(client, headers, opt_in=False) as (reader, _):
        reader.send_json({"t": "sync", "since": 1})
        assert [(frame["path"], frame["rev"]) for frame in (receive(reader, "change"), receive(reader, "change"))] == [
            ("notes/a.md", 2), ("archive/a.md", 3),
        ]
        assert receive(reader, "synced")["seq"] == 3
    with session(client, headers) as (author, hello):
        author.send_json(command(hello, "delete", "archive/a.md"))
        assert receive(author, "change")["deleted"] is True
        result(author, 4)


def test_folders_are_implicit_allow_only_whole_nonconflicting_subtrees(catalog):
    store, client, headers, _ = catalog
    store.put("game", "tree/a.md", "A", None)
    store.put("game", "tree/nest/b.markdown", "B", None)
    store.put("game", "sibling/c.txt", "C", None)
    store.put("game", "treehouse/next.md", "not a child", None)
    with session(client, headers) as (socket, hello):
        for operation, path, extra, code in [
            ("create_folder", "empty", {}, "unsupported_operation"),
            ("delete_folder", "missing", {}, "not_found"),
            ("move_folder", "tree", {"target": "tree/deeper"}, "target_exists"),
            ("move_folder", "tree", {"target": "sibling"}, "target_exists"),
            ("move_folder", "tree", {"target": "Sibling/new"}, "target_exists"),
        ]:
            socket.send_json(command(hello, operation, path, **extra))
            refusal(socket, code)
            assert store.seq("game") == 4
        socket.send_json(command(hello, "move_folder", "tree", target="archive/tree"))
        assert [(f["path"], f["deleted"], f["content"]) for f in (receive(socket, "change") for _ in range(4))] == [
            ("tree/a.md", True, None), ("tree/nest/b.markdown", True, None),
            ("archive/tree/a.md", False, "A"), ("archive/tree/nest/b.markdown", False, "B"),
        ]
        result(socket, 8)
        socket.send_json(command(hello, "delete_folder", "archive", expected_rev=8))
        assert [receive(socket, "change")["deleted"] for _ in range(2)] == [True, True]
        result(socket, 10)
        assert store.doc("game", "sibling/c.txt").content == "C"
        assert store.doc("game", "treehouse/next.md").content == "not a child"


def test_document_move_reports_sorted_referrers_only_to_author_without_touching_them(catalog):
    store, client, headers, _ = catalog
    source = "# A unique title\n[[old/a]] and [self](./a.md)"
    store.put("game", "old/a.md", source, None)
    relative = store.put("game", "nested/z.txt", '[link](../old/a.md#detail "title")\r\n', None)
    wiki = store.put("game", "a.md", "[[ /old/a.md/ |shown ]] [[A unique title]]", None)
    code = store.put("game", "code.md", "`[[old/a]]` or \\[[old/a]] or ![image](old/a.md)", None)
    store.put("other", "another.md", "[[old/a]]", None)
    store.put("game", "deleted.md", "[[old/a]]", None)
    store.delete("game", "deleted.md", None)
    with session(client, headers) as (author, hello), session(client, headers, opt_in=False) as (legacy, _):
        author.send_json(command(hello, "move", "old/a.md", target="new/renamed.md"))
        frames = [receive(author, "change") for _ in range(2)]
        assert [receive(legacy, "change") for _ in range(2)] == frames
        assert [(f["path"], f["content"]) for f in frames] == [("old/a.md", None), ("new/renamed.md", source)]
        result(author, 8, referrers=["a.md", "nested/z.txt"])
        legacy.send_json({"t": "sync", "since": 8})
        assert receive(legacy, "synced")["seq"] == 8
    assert store.doc("game", relative.path) == relative
    assert store.doc("game", wiki.path) == wiki
    assert store.doc("game", code.path) == code
    assert store.seq("other") == 1


def test_folder_rename_preserves_wiki_identity_and_mends_only_live_markdown_destinations(catalog):
    store, client, headers, _ = catalog
    moved_text = "# A unique title\r\n\r\n[inside](./child.txt) [[a/child]]\r\n"
    store.put("game", "a/dash.md", moved_text, None)
    store.put("game", "a/child.txt", "Child", None)
    store.put("game", "a/My note.md", "Space", None)
    store.put("game", "mid/dash.txt", "Other dash", None)
    line = '[[  /a/dash.md/ | shown ]] [[dash]] [[A unique title]] [go](<a/My note.md#h> "Title")'
    expected_line = '[[  /zed folder/dash.md/ | shown ]] [[zed folder/dash]] [[A unique title]] [go](<zed folder/My note.md#h> "Title")'
    url = '[go](./a/My%20note.md?mode=1#h) \\\\[[a/child]]'
    expected_url = '[go](./zed%20folder/My%20note.md?mode=1#h) \\\\[[zed folder/child]]'
    literal = "\r\n".join([
        '``literal ` [[a/dash]] [doc](a/dash.md) `` \\[[a/dash]] \\[doc](a/dash.md)',
        '[remote](https://example.invalid/a/dash.md) [abs](/a/dash.md) [missing](a/gone.md)',
        '[asset](a/image.png) ![image [[a/dash]]](a/dash.md "contains [[a/dash]]")',
        '[[a/gone]] <!-- [[a/dash]]\r\n\r\n[comment](a/dash.md) -->',
        '<code>[[a/dash]]</code><span title="[[a/dash]]"></span>',
        '',
        '> ~~~~markdown\r\n> [[a/dash]] [doc](a/dash.md)\r\n> ~~~\r\n> [[a/dash]]\r\n> ~~~~',
        '',
        '~~~\r\n- ~~~\r\n[[a/dash]]\r\n~~~',
        '',
        '  - ~~~\r\n    [[a/dash]]\r\n    ~~~',
        '',
        'Spanning `[[a/dash]]\r\n    a soft break`',
        '',
        '# Heading before indented code',
        '    [[a/dash]] [doc](a/dash.md)',
        '',
        '-     [[a/dash]]',
        '',
        '[definition]: a/dash.md\r\n  "title [[a/dash]]"',
        '',
        '<!--\r\n~~~\r\n[[a/dash]]\r\n-->',
        '',
        '<div>\r\n[[a/dash]]\r\n</div>',
        '',
        '[[a/dash|live after all literals]]',
        '',
    ])
    referrer = "\ufeff" + line + "\r\n" + url + "\r\n" + literal
    expected = ("\ufeff" + expected_line + "\r\n" + expected_url + "\r\n"
                + literal.replace("[[a/dash|live", "[[zed folder/dash|live"))
    store.put("game", "ref.md", referrer, None)
    untouched = store.put("game", "unchanged.txt", "No links.\r\n\r\n", None)

    with session(client, headers) as (author, hello), session(client, headers, opt_in=False) as (peer, _):
        author.send_json(command(hello, "move_folder", "a", target="zed folder"))
        changes = [receive(author, "change") for _ in range(7)]
        assert [receive(peer, "change") for _ in range(7)] == changes
        result(author, 13)
    assert [(row["path"], row["rev"]) for row in changes] == list(zip([
        "a/My note.md", "a/child.txt", "a/dash.md",
        "zed folder/My note.md", "zed folder/child.txt", "zed folder/dash.md", "ref.md",
    ], range(7, 14)))
    assert changes[-2]["content"] == moved_text.replace("[[a/child]]", "[[zed folder/child]]")
    assert changes[-1]["content"] == expected
    assert changes[-1]["by"]["id"] is not None
    assert store.doc("game", "ref.md").content == expected
    assert store.doc("game", untouched.path) == untouched


def test_folder_reparent_rebases_resolved_incoming_and_outgoing_links(catalog):
    store, client, headers, _ = catalog
    # Both outgoing and incoming paths need rebasing; links that travel
    # together still resolve verbatim and root-relative/external links are not ours.
    original = "[outside](../../common.md#h) [inside](./sibling.md) [unresolved](../../missing.md)\n"
    store.put("game", "src/tree/note.md", original, None)
    store.put("game", "src/tree/sibling.md", "sibling", None)
    store.put("game", "common.md", "[incoming](src/tree/note.md) [[src/tree/note]]\n", None)
    target = "archive/deep/here/tree"
    with session(client, headers) as (socket, hello):
        socket.send_json(command(hello, "move_folder", "src/tree", target=target))
        frames = [receive(socket, "change") for _ in range(5)]
        result(socket, 8)
        assert [(f["path"], f["content"]) for f in frames[-3:]] == [
            (target + "/note.md", original.replace("../../common.md", "../../../../common.md")),
            (target + "/sibling.md", "sibling"),
            ("common.md", f"[incoming]({target}/note.md) [[{target}/note]]\n"),
        ]


def test_folder_move_refuses_when_live_wiki_destination_cannot_be_represented(catalog):
    store, client, headers, _ = catalog
    store.put("game", "old/a.md", "A", None)
    store.put("game", "outside.md", "[[old/a]]", None)
    before = store.snapshot("game")
    with session(client, headers) as (socket, hello):
        socket.send_json(command(hello, "move_folder", "old", target="new [chapter]"))
        refusal(socket, "invalid_request")
    assert store.snapshot("game") == before


def test_referrer_fanout_and_expansion_use_the_existing_catalog_limits(catalog, monkeypatch):
    store, client, headers, _ = catalog
    store.put("game", "old/a.md", "A", None)
    store.put("game", "ref.md", "[[old/a]] " * 4, None)
    before = store.snapshot("game")
    with session(client, headers) as (socket, hello):
        with monkeypatch.context() as limits:
            limits.setattr(remote_store, "CATALOG_MAX_DOCUMENTS", 1)
            socket.send_json(command(hello, "move", "old/a.md", target="new/a.md"))
            refusal(socket, "payload_too_large")
            socket.send_json(command(hello, "move_folder", "old", target="new"))
            refusal(socket, "payload_too_large")
        monkeypatch.setattr(remote_store.protocol, "MAX_DOC_BYTES", 48)
        socket.send_json(command(hello, "move_folder", "old", target="longer-folder"))
        refusal(socket, "payload_too_large")
    assert store.snapshot("game") == before


@pytest.mark.parametrize("operation, source, target", [
    ("move", "old/a.md", "new/a.md"), ("move_folder", "old", "new"),
])
def test_catalog_move_refuses_active_referrer_but_not_unrelated_room(catalog, operation, source, target):
    store, client, headers, _ = catalog
    store.put("game", "old/a.md", "A", None)
    referrer = store.put("game", "ref.md", "[[old/a]]", None)
    other = store.put("game", "other.md", "`[[old/a]]`", None)
    before = store.snapshot("game")
    with session(client, headers) as (author, hello), session(client, headers, opt_in=False) as (peer, _):
        peer.send_json({"t": "join", "sid": "ref", "path": referrer.path, "base_rev": referrer.rev, "client_id": 1})
        assert receive(peer, "joined")["seeded"] is False
        author.send_json(command(hello, operation, source, target=target))
        refusal(author, "active_room")
        assert store.snapshot("game") == before
        peer.send_json({"t": "leave", "sid": "ref"})
        peer.send_json({"t": "join", "sid": "other", "path": other.path, "base_rev": other.rev, "client_id": 2})
        assert receive(peer, "joined")["seeded"] is False
        author.send_json(command(hello, operation, source, target=target))
        revised = operation == "move_folder"
        frames = [receive(author, "change") for _ in range(3 if revised else 2)]
        assert [receive(peer, "change") for _ in frames] == frames
        result(author, 6 if revised else 5, referrers=None if revised else ["ref.md"])
    assert store.doc("game", other.path) == other


def test_failed_external_referrer_write_rolls_back_folder_delta_and_does_not_publish(catalog, monkeypatch):
    store, client, headers, _ = catalog
    store.put("game", "old/a.md", "A", None)
    store.put("game", "ref.md", "[[old/a]]", None)
    before = store.snapshot("game")
    put = store.put

    def fail_referrer(space, path, content, author):
        if path == "ref.md":
            assert store.doc(space, "old/a.md").deleted
            assert store.doc(space, "new/a.md").content == "A"
            raise CatalogMutationError("payload_too_large")
        return put(space, path, content, author)

    monkeypatch.setattr(store, "put", fail_referrer)
    with session(client, headers) as (author, hello), session(client, headers, opt_in=False) as (peer, _):
        author.send_json(command(hello, "move_folder", "old", target="new"))
        refusal(author, "payload_too_large")
        peer.send_json({"t": "sync", "since": 2})
        assert receive(peer, "synced")["seq"] == 2
    assert store.snapshot("game") == before


def test_stale_referrer_edit_wins_fence_and_fresh_mend_preserves_other_edits(catalog):
    store, client, headers, _ = catalog
    store.put("game", "old/a.md", "A", None)
    store.put("game", "ref.md", "[[old/a]]", None)
    saved = "# New heading\r\n\r\nText: [[old/a|A]]\r\nTail\r\n"
    with session(client, headers) as (author, hello), session(client, headers, opt_in=False) as (peer, _):
        peer.send_json({"t": "put", "id": 1, "path": "ref.md", "base_rev": 2, "content": saved})
        assert receive(peer, "ack")["rev"] == 3
        assert receive(author, "change")["content"] == saved
        author.send_json(command(hello, "move_folder", "old", target="new"))
        refusal(author, "snapshot_changed")
        assert store.doc("game", "ref.md").content == saved
        assert store.doc("game", "old/a.md").content == "A"
        author.send_json(command(hello, "move_folder", "old", target="new", expected_rev=3))
        changes = [receive(author, "change") for _ in range(3)]
        assert changes[-1]["content"] == saved.replace("old/a", "new/a")
        result(author, 6)


def test_two_competing_operations_from_same_snapshot_choose_one_whole_delta(catalog):
    store, client, headers, _ = catalog
    store.put("game", "a.md", "before", None)
    with session(client, headers) as (alice, initial), session(client, headers) as (bob, concurrent):
        alice.send_json(command(initial, "move", "a.md", target="moved.md"))
        bob.send_json(command(concurrent, "delete", "a.md"))
        first = receive(alice, "change")
        assert receive(bob, "change") == first
        assert (first["rev"], first["path"], first["deleted"]) == (2, "a.md", True)
        if store.seq("game") == 3:
            second = receive(alice, "change")
            assert receive(bob, "change") == second
            assert (second["rev"], second["path"], second["content"]) == (3, "moved.md", "before")
            result(alice, 3)
            refusal(bob, "snapshot_changed")
        else:
            assert store.doc("game", "moved.md") is None
            result(bob, 2)
            refusal(alice, "snapshot_changed")


def test_unrelated_document_write_invalidates_exact_project_snapshot(catalog):
    store, client, headers, _ = catalog
    store.put("game", "a.md", "before", None)
    with session(client, headers) as (author, initial), session(client, headers, opt_in=False) as (peer, _):
        peer.send_json({"t": "put", "id": 1, "base_rev": 0, "path": "unrelated.md", "content": "updated"})
        assert receive(peer, "ack")["rev"] == 2
        assert receive(author, "change")["path"] == "unrelated.md"
        author.send_json(command(initial, "delete", "a.md"))
        refusal(author, "snapshot_changed")
        assert store.doc("game", "a.md").content == "before"
        author.send_json(command(initial, "delete", "a.md", expected_rev=2))
        assert receive(author, "change")["deleted"]
        result(author, 3)


def test_failed_second_folder_write_rolls_back_seq_rows_and_frames(catalog, monkeypatch):
    store, client, headers, _ = catalog
    store.put("game", "tree/a.md", "A", None)
    store.put("game", "tree/b.md", "B", None)
    before = store.snapshot("game")
    put = store.put

    def fail_second(space, path, content, author):
        if path == "archive/b.md":
            raise CatalogMutationError("target_exists")
        return put(space, path, content, author)

    monkeypatch.setattr(store, "put", fail_second)
    with session(client, headers) as (author, hello), session(client, headers, opt_in=False) as (peer, _):
        author.send_json(command(hello, "move_folder", "tree", target="archive"))
        refusal(author, "target_exists")
        peer.send_json({"t": "sync", "since": 2})
        assert receive(peer, "synced")["seq"] == 2
    assert store.snapshot("game") == before


def test_folder_count_and_aggregate_content_caps_precede_all_writes(catalog, monkeypatch):
    store, client, headers, _ = catalog
    store.put("game", "tree/a.md", "1234", None)
    store.put("game", "tree/b.md", "5678", None)
    before = store.snapshot("game")
    with session(client, headers) as (socket, hello):
        monkeypatch.setattr(remote_store, "CATALOG_MAX_DOCUMENTS", 1)
        socket.send_json(command(hello, "delete_folder", "tree"))
        refusal(socket, "payload_too_large")
        monkeypatch.setattr(remote_store, "CATALOG_MAX_DOCUMENTS", 2)
        monkeypatch.setattr(remote_store, "CATALOG_MAX_CONTENT_BYTES", 11)
        socket.send_json(command(hello, "move_folder", "tree", target="archive"))
        refusal(socket, "payload_too_large")
    assert store.snapshot("game") == before


def test_catalog_mutation_cannot_reset_even_an_unseeded_room(catalog):
    store, client, headers, _ = catalog
    store.put("game", "tree/a.md", "A", None)
    with session(client, headers) as (author, hello), session(client, headers, opt_in=False) as (editor, _):
        editor.send_json({"t": "join", "sid": "room", "path": "tree/a.md", "base_rev": 1, "client_id": 1})
        assert receive(editor, "joined")["seeded"] is False
        for operation, path, fields in [
            ("delete", "tree/a.md", {}), ("delete_folder", "tree", {}),
            ("move_folder", "tree", {"target": "archive"}), ("move", "other.md", {"target": "tree/a.md"}),
        ]:
            author.send_json(command(hello, operation, path, **fields))
            refusal(author, "active_room")
        assert store.seq("game") == 1
        editor.send_json({"t": "leave", "sid": "room"})
        editor.send_json({"t": "sync", "since": 1})
        assert receive(editor, "synced")["seq"] == 1
        author.send_json(command(hello, "delete", "tree/a.md"))
        assert receive(author, "change")["deleted"] is True
        result(author, 2)
        assert receive(editor, "change")["deleted"] is True
        editor.send_json({
            "t": "put", "id": 2, "path": "tree/a.md", "content": "queued room save", "base_rev": 1, "live": "room",
        })
        assert receive(editor, "nack")["current"]["rev"] == 2
        assert store.doc("game", "tree/a.md").deleted


@pytest.mark.parametrize(("fields", "code"), [
    ({"scope": "other"}, "scope_mismatch"), ({"scope": "Game"}, "invalid_request"),
    ({"expected_epoch": "f" * 32}, "snapshot_changed"), ({"expected_rev": True}, "invalid_request"),
    ({"expected_rev": -1}, "invalid_request"), ({"path": "../x.md"}, "invalid_request"),
    ({"path": "a/../x.md"}, "invalid_request"), ({"path": "a\\x.md"}, "invalid_request"),
    ({"path": "file.md:stream.md"}, "invalid_request"), ({"path": "CON.md"}, "invalid_request"),
    ({"path": "archive./x.md"}, "invalid_request"), ({"path": " long.md"}, "invalid_request"),
    ({"path": "ARCHIV~1/x.md"}, "invalid_request"), ({"path": "x.png"}, "invalid_request"),
    ({"target": "y.md"}, "invalid_request"), ({"operation": "rename"}, "invalid_request"),
    ({"content": "x" * 1_000_001}, "invalid_request"), ({"content": "\0" * 700_000}, "payload_too_large"),
])
def test_rejections_do_not_write_any_project(catalog, fields, code):
    store, client, headers, _ = catalog
    with session(client, headers) as (socket, hello):
        socket.send_json(command(hello, "create", "new.md") | fields)
        refusal(socket, code)
        assert store.seq("game") == store.seq("other") == 0


def test_existing_files_and_implicit_directories_are_not_overwritten(catalog):
    store, client, headers, _ = catalog
    store.put("game", "Archive/notes.md", "notes", None)
    store.put("game", "index.md", "index", None)
    with session(client, headers) as (socket, hello):
        for path in ("Archive/notes.md", "archive/new.md", "index.md/child.md", "Archive/notes.md/child.md"):
            socket.send_json(command(hello, "create", path))
            refusal(socket, "target_exists")
        socket.send_json(command(hello, "move", "index.md", target="ARCHIVE/notes.md"))
        refusal(socket, "target_exists")
        assert store.seq("game") == 2


def test_unnegotiated_and_revoked_clients_cannot_mutate(catalog):
    store, client, headers, user = catalog
    with session(client, headers, opt_in=False) as (socket, hello):
        socket.send_json(command(hello, "create", "old.md"))
        refusal(socket, "unsupported_operation")
    with session(client, headers) as (socket, hello):
        store.revoke_user_by_id(user.id, user.metadata_revision, user.credential_version)
        with pytest.raises(WebSocketDisconnect) as denied:
            socket.send_json(command(hello, "create", "revoked.md"))
            receive(socket, "catalog_result")
        assert denied.value.code == 4401
    assert store.seq("game") == 0

#!/usr/bin/env bash
set -euo pipefail

# Build the Arch Linux package from the current checkout (dev spec §2.5).
if [[ ${1:-} == --help || ${1:-} == -h ]]; then
    printf 'Usage: bash build.sh\nBuilds desktop/dist/linux/voxarium-studio-*.pkg.tar.zst on Arch Linux x86_64.\nSet PKGREL to rebuild the same version with a new package revision (default: 1).\n'
    exit 0
fi
if (( $# )); then
    printf 'Unexpected arguments. See bash build.sh --help.\n' >&2
    exit 2
fi
if [[ $(uname -s) != Linux || $(uname -m) != x86_64 ]]; then
    printf 'Build on an x86_64 Arch Linux system with makepkg.\n' >&2
    exit 1
fi
if (( EUID == 0 )); then
    printf 'Run the build as a regular user.\n' >&2
    exit 1
fi
for tool in git node npm uv makepkg fakeroot zstd; do
    if ! command -v "$tool" >/dev/null; then
        printf 'Missing %s. Install base-devel, git, nodejs, npm and uv.\n' "$tool" >&2
        exit 1
    fi
done

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
cd -- "$repo_root"
export STUDIO_PKGREL=${PKGREL:-1}
if [[ ! $STUDIO_PKGREL =~ ^[1-9][0-9]*(\.[0-9]+)?$ ]]; then
    printf 'Invalid PKGREL: %s\n' "$STUDIO_PKGREL" >&2
    exit 2
fi

work_dir=$(mktemp -d "${TMPDIR:-/tmp}/voxarium-studio-arch.XXXXXXXX")
publish_dir=
cleanup() {
    rm -rf -- "$work_dir"
    if [[ -n $publish_dir ]]; then
        rm -rf -- "$publish_dir"
    fi
}
trap cleanup EXIT

# Build away from the checkout so npm and Vite do not touch a developer's running Studio.
# Copy the working files and omit ignored files such as .env and plugin environments.
checkout="$work_dir/source"
git clone --quiet --shared --no-checkout -- "$repo_root" "$checkout"
git -C "$checkout" read-tree HEAD
git ls-files -z --cached --others --exclude-standard --deduplicate |
    while IFS= read -r -d '' file; do
        if [[ -f $file || -L $file ]]; then
            printf '%s\0' "$file"
        fi
    done |
    tar -c --no-recursion --null -T - |
    tar -x -C "$checkout"

# Pacman orders release numbers and commit counts. The wheel and SPA keep the build label.
description=$(git -C "$checkout" describe --first-parent --tags --long \
    --match 'v[0-9]*.[0-9]*' --match '[0-9]*.[0-9]*' HEAD 2>/dev/null || true)
if [[ $description =~ ^v?([0-9]+\.[0-9]+)(\.([0-9]+))?(-([[:alpha:]][0-9A-Za-z.-]*))?-([0-9]+)-g([[:xdigit:]]+)$ ]]; then
    release=${BASH_REMATCH[1]}.${BASH_REMATCH[3]:-0}
    prerelease=${BASH_REMATCH[5]}
    commits=${BASH_REMATCH[6]}
    commit=${BASH_REMATCH[7]}
    release+=${prerelease//-/.}
else
    release=$(node -p 'require(process.argv[1]).version' "$checkout/frontend/package.json")
    commits=$(git -C "$checkout" rev-list --first-parent --count HEAD)
    commit=$(git -C "$checkout" rev-parse --short HEAD)
fi
export STUDIO_PKGVER=$release
if (( commits )); then
    STUDIO_PKGVER+=.r$commits.g$commit
fi

cp -- packaging/arch/PKGBUILD "$work_dir/PKGBUILD"
(
    cd -- "$work_dir"
    export BUILDDIR="$work_dir/build" PKGDEST="$work_dir" PKGEXT='.pkg.tar.zst'
    makepkg --nosign
)

package=voxarium-studio-$STUDIO_PKGVER-$STUDIO_PKGREL-x86_64.pkg.tar.zst
output_dir="$repo_root/desktop/dist/linux"
mkdir -p -- "$output_dir"
publish_dir=$(mktemp -d "$output_dir/.voxarium-studio.XXXXXXXX")
cp -- "$work_dir/$package" "$publish_dir/$package"
mv -fT -- "$publish_dir/$package" "$output_dir/$package"
printf '\nPackage: %s/%s\n' "$output_dir" "$package"
printf 'Install or upgrade: sudo pacman -U %q\n' "$output_dir/$package"

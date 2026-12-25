#!/bin/sh
# Copies the Safari build of the browser extension into the Safari web
# extension target being built. The "Embed the web extension" build phase of
# TimeHexSafari (iOS) and TimeHexSafariMac (macOS) runs it.
#
# The web extension is the `extension/` package at the root of the
# repository, built with:
#
#     pnpm --dir extension install
#     pnpm --dir extension build:safari
#
# Xcode does not run that build itself: it needs Node, and a build phase that
# found it on one machine's PATH and not another's would make the result
# depend on who built it. So a missing build is an error, and a build older
# than the extension's sources is a warning.
set -eu

extension_dir="${SRCROOT}/../extension"
build_dir="${extension_dir}/.output/safari-mv3"
destination="${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}"

if [ ! -f "${build_dir}/manifest.json" ]; then
    echo "error: The Safari build of the browser extension is missing. From the repository root, run: pnpm --dir extension install && pnpm --dir extension build:safari"
    exit 1
fi

newer=$(find \
    "${extension_dir}/entrypoints" "${extension_dir}/components" "${extension_dir}/lib" \
    "${extension_dir}/assets" "${extension_dir}/public" "${extension_dir}/wxt.config.ts" \
    "${extension_dir}/package.json" "${SRCROOT}/../shared/triggers" \
    -type f -newer "${build_dir}/manifest.json" 2>/dev/null | head -n 1)
if [ -n "${newer}" ]; then
    echo "warning: The Safari build of the browser extension is older than ${newer#"${SRCROOT}/../"}. Run: pnpm --dir extension build:safari"
fi

# The destination is the extension's bundle (iOS) or its Resources folder
# (macOS), so it also holds what Xcode built. Replace only the entries the
# build has, which also clears chunks left over from an earlier build.
mkdir -p "${destination}"
for entry in "${build_dir}"/*; do
    rm -rf "${destination:?}/$(basename "${entry}")"
    cp -R "${entry}" "${destination}/"
done

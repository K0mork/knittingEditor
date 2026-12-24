#!/bin/sh
set -eu

APP_PATH="${1:-}"
if [ -z "$APP_PATH" ] || [ ! -d "$APP_PATH" ]; then
  echo "usage: $0 /path/to/knittingEditor.app" >&2
  exit 2
fi

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
REPO_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)

"$SCRIPT_DIR/check-app-bundle.sh" "$APP_PATH"
"$SCRIPT_DIR/check-app-store-docs.sh"

INFO_PLIST="$APP_PATH/Info.plist"
ICON_PATH="$REPO_ROOT/App/AppIcon.icon/icon.json"
LAUNCH_COLORSET_PATH="$REPO_ROOT/App/Assets.xcassets/LaunchBackground.colorset/Contents.json"

for required in "$INFO_PLIST" "$ICON_PATH" \
  "$LAUNCH_COLORSET_PATH" \
  "$REPO_ROOT/docs/APP_STORE_METADATA.md" \
  "$REPO_ROOT/docs/APP_REVIEW_NOTES.md" \
  "$REPO_ROOT/../public/privacy/app/index.html" \
  "$REPO_ROOT/docs/APP_STORE_CHECKLIST.md"; do
  if [ ! -f "$required" ]; then
    echo "missing release asset or document: $required" >&2
    exit 1
  fi
done

plutil -lint "$INFO_PLIST" >/dev/null
bundle_id=$(plutil -extract CFBundleIdentifier raw -o - "$INFO_PLIST")
short_version=$(plutil -extract CFBundleShortVersionString raw -o - "$INFO_PLIST")
build_version=$(plutil -extract CFBundleVersion raw -o - "$INFO_PLIST")
display_name=$(plutil -extract CFBundleDisplayName raw -o - "$INFO_PLIST")
package_type=$(plutil -extract CFBundlePackageType raw -o - "$INFO_PLIST" 2>/dev/null || true)

[ "$bundle_id" = "com.k0mork.knittingEditor" ] || {
  echo "unexpected bundle identifier: $bundle_id" >&2
  exit 1
}
[ -n "$short_version" ] && [ -n "$build_version" ] && [ -n "$display_name" ] || {
  echo "bundle version or display name is missing" >&2
  exit 1
}
# App Store Connectは、CFBundlePackageTypeがAPPLでないアプリのアップロードを拒否する。
[ "$package_type" = "APPL" ] || {
  echo "CFBundlePackageType must be APPL: ${package_type:-<missing>}" >&2
  exit 1
}
encryption=$(plutil -extract ITSAppUsesNonExemptEncryption raw -o - "$INFO_PLIST" 2>/dev/null || true)
[ "$encryption" = "false" ] || {
  echo "ITSAppUsesNonExemptEncryption must be false: ${encryption:-<missing>}" >&2
  exit 1
}
[ "$display_name" = "棒針編み図" ] || {
  echo "unexpected display name: $display_name" >&2
  exit 1
}

launch_color_name=$(plutil -extract UILaunchScreen.UIColorName raw -o - "$INFO_PLIST" 2>/dev/null || true)
[ "$launch_color_name" = "LaunchBackground" ] || {
  echo "unexpected launch screen color asset: ${launch_color_name:-<missing>}" >&2
  exit 1
}
jq -e '.colors | type == "array" and any(.[]; .idiom == "universal" and .color["color-space"] == "srgb")' "$LAUNCH_COLORSET_PATH" >/dev/null

node "$SCRIPT_DIR/check-app-icons.mjs"

node "$SCRIPT_DIR/check-screenshots.mjs"

echo "release assets are valid: bundle=$bundle_id version=$short_version($build_version) display=$display_name"

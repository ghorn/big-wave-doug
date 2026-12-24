#!/bin/sh
# No network or package installs. Use the normal Rust target when available.
# This checkout can also build from local rust-src (tested with Rust 1.99).
set -eu
cd "$(dirname "$0")"
target=wasm32-unknown-unknown
root=$(rustc --print sysroot)
libs="$root/lib/rustlib/$target/lib"
src="$root/lib/rustlib/src/rust/library"
if ! test -d "$libs"; then
  test -f "$src/core/src/lib.rs" || { echo "Requires an installed wasm32-unknown-unknown target or rust-src." >&2; exit 1; }
  libs="${TMPDIR:-/tmp}/big-wave-doug-$(rustc -V | tr ' /()' '_')"
  mkdir -p "$libs"
  for name in core compiler_builtins; do
    if ! test -f "$libs/lib$name.rlib"; then
      set -- "$src/core/src/lib.rs"
      if test "$name" = compiler_builtins; then
        set -- --cfg 'feature="compiler-builtins"' --cfg 'feature="mem"' "$src/compiler-builtins/compiler-builtins/src/lib.rs"
      fi
      RUSTC_BOOTSTRAP=1 rustc --crate-name "$name" --crate-type rlib --target "$target" -C panic=abort -C opt-level=2 --edition=2024 -L "$libs" "$@" -o "$libs/lib$name.$$.rlib"
      mv "$libs/lib$name.$$.rlib" "$libs/lib$name.rlib"
    fi
  done
fi
rustc --crate-name ocean --crate-type cdylib --target "$target" --edition=2021 -C panic=abort -C opt-level=3 -C lto -C strip=symbols -L "$libs" src/lib.rs -o "../ocean.$$.wasm"
mv "../ocean.$$.wasm" ../ocean.wasm

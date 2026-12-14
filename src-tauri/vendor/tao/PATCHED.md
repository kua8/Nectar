tao 0.35.3 with upstream pull request 1296 applied (show a window only after its styles are updated, which stops a title bar flashing on undecorated windows). Remove this folder and the [patch.crates-io] entry in Cargo.toml once Tauri uses tao 0.37 or newer.
On top of that, WS_VISIBLE is only removed from windows that are not already visible, otherwise every click-through toggle flickers.

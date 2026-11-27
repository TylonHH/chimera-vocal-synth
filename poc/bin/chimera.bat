@echo off
REM CHIMERA's CLI from the Linux build container. Usage: poc\bin\chimera.bat render notes poc\songs\alle-meine-entchen.json poc\out\entchen
docker run --rm -v F:/_CODEX/_chimera-vocal-synth:/w -w /w -v chimera-target:/target -v chimera-rustup:/usr/local/rustup -v chimera-cargo:/usr/local/cargo -e CARGO_TARGET_DIR=/target -e PATH=/usr/local/cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin rust:1-bookworm /target/release/chimera %*

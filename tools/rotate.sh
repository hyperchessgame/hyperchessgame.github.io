#!/bin/sh
# Rotate the versions: the beta becomes the main game, the alpha becomes the beta,
# and the alpha folder is left as a copy of the new beta, ready for new alpha features.
# Run it from the top of the repository, check the changes with "git diff", then edit
# channels.json (versions and "live") and commit.
set -e
[ -f beta/index.html ] && [ -f alpha/index.html ] || { echo "Needs beta/index.html and alpha/index.html"; exit 1; }
cp beta/index.html index.html
cp alpha/index.html beta/index.html
echo "Done. Now update channels.json: main gets the old beta version, beta the old alpha version."

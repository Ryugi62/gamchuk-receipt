#!/bin/sh
# 정적 데모 묶음 _site/ — web + domain + application + adapters (+ 데브넷 영수증)
set -e
rm -rf _site && mkdir -p _site
cp -R web/. _site/
cp -R domain application adapters _site/
[ -f receipts/devnet.json ] && cp receipts/devnet.json _site/data/devnet.json || true
echo "site ok"

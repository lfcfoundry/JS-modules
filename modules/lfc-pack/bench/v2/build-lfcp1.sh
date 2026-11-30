#!/bin/sh
# Builds the format-1 baseline adapter from a JS-modules checkout: sh build-lfcp1.sh /home/user/JS-modules
cat "$1/modules/lfc-pack/lfc-pack.js" adapter-lfcp1.js > lfcp1.js && cp lfcp1.js lfcp1-aa.js

#!/bin/sh
# Copyright (c) 2026 LFC Foundry. MIT License
# Fetches and slices the LFCP design data sets into work/data (run from the
# folder above this one: docs/codex-handoffs/lfcp-design-2026.11.29).
# Every file is checked against data/SHA256SUMS. A MISMATCH means the public
# file changed since 2026.11.29: keep going, but say so in your report, and do
# not compare those sizes with the numbers in DESIGN.md.
# Usage: sh data/fetch.sh [set ...]   sets: sec sba ecom ipl landreg exo pv wiki
set -u
W=work/data; mkdir -p "$W/src"; SUMS="$(pwd)/data/SHA256SUMS"
UA="Mozilla/5.0 (research script; LFC Foundry JS-modules)"
get() { [ -s "$W/src/$2" ] || curl -fsSL --retry 3 -A "$UA" -o "$W/src/$2" "$1" || echo "FETCH FAILED: $1"; }
check() { want=$(grep "  $1\$" "$SUMS" | cut -d' ' -f1); have=$(cd "$W" && sha256sum "$1" 2>/dev/null | cut -d' ' -f1)
  if [ "$want" = "$have" ]; then echo "MATCH    $1"; else echo "MISMATCH $1 (changed or missing)"; fi; }
WB=https://lfcfoundry.github.io/lfcp-workbench/laptop-race-tester/data
sets=${*:-"sec sba ecom ipl landreg exo pv wiki"}
for s in $sets; do case $s in
 sec) B=data/sec  # bundled copy of the three slices (sec.gov answers downloads with HTTP 403)
      if [ -s "$B/sec_num.tsv.gz" ] && [ -s "$B/sec_pre.tsv.gz" ] && [ -s "$B/sec_tag.tsv.gz" ]; then
        for t in num pre tag; do gzip -dc "$B/sec_$t.tsv.gz" > "$W/sec_$t.tsv"; check sec_$t.tsv; done
      else
        get https://www.sec.gov/files/dera/data/financial-statement-data-sets/2026q1.zip 2026q1.zip; check src/2026q1.zip
        for t in num pre tag; do unzip -p "$W/src/2026q1.zip" $t.txt | head -200001 > "$W/sec_$t.tsv"; check sec_$t.tsv; done
      fi ;;
 sba) get https://files.usaspending.gov/award_data_archive/FY2025_073_Assistance_Full_20261106.zip FY2025_073_Assistance_Full_20261106.zip
      check src/FY2025_073_Assistance_Full_20261106.zip; Z="$W/src/FY2025_073_Assistance_Full_20261106.zip"
      unzip -p "$Z" | head -25001 > "$W/sba.csv"; check sba.csv
      unzip -p "$Z" | python3 -I -c "
import sys,csv
r=csv.reader(sys.stdin);w=csv.writer(sys.stdout,lineterminator='\n');w.writerow(next(r))
for i,row in enumerate(r):
  if i>=200000: w.writerow(row)
  if i>=225000-1: break" > "$W/sba_late.csv"; check sba_late.csv ;;
 ecom) get $WB/ecom-latin1.csv.gz ecom-latin1.csv.gz; zcat "$W/src/ecom-latin1.csv.gz" | head -100001 > "$W/ecom.csv"; check ecom.csv ;;
 ipl) get https://cricsheet.org/downloads/ipl_male_csv2.zip ipl.zip; unzip -p "$W/src/ipl.zip" all_matches.csv | head -200001 > "$W/ipl.csv"; check ipl.csv ;;
 landreg) get http://prod.publicdata.landregistry.gov.uk.s3-website-eu-west-1.amazonaws.com/pp-2023.csv pp-2023.csv
      (echo "tid,price,date,postcode,ptype,newbuild,tenure,paon,saon,street,locality,town,district,county,cat,status"; head -200000 "$W/src/pp-2023.csv") > "$W/landreg_h.csv"; check landreg_h.csv ;;
 exo) get $WB/exo.csv.gz exo.csv.gz; zcat "$W/src/exo.csv.gz" > "$W/exo.csv"; check exo.csv ;;
 pv) get $WB/pageviews-20240115-110000.gz pageviews-20240115-110000.gz
      (echo "project page views bytes"; zcat "$W/src/pageviews-20240115-110000.gz" | head -200000) > "$W/pv.txt"; check pv.txt ;;
 wiki) get https://huggingface.co/datasets/wikimedia/wikipedia/resolve/main/20231101.simple/train-00000-of-00001.parquet wikipedia-simple-20231101-train.parquet
      check src/wikipedia-simple-20231101-train.parquet; ln -sf src/wikipedia-simple-20231101-train.parquet "$W/wikipedia-simple-20231101-train.parquet" ;;
 *) echo "unknown set $s" ;;
esac; done

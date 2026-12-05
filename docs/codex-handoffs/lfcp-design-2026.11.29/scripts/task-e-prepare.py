# Copyright (c) 2026 LFC Foundry. MIT License
"""Prepare three public Task E snapshots as typed columns and Parquet zstd-3."""
import csv
import hashlib
import json
import os
import zipfile

import pyarrow as pa
import pyarrow.parquet as pq

DATA = 'work/data/task-e'
OUT = 'work/out'
SOURCES = {
    'geonames_cities15000': 'https://download.geonames.org/export/dump/cities15000.zip',
    'usgs_all_month': 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_month.csv',
    'chicago_food_inspections_50000': 'https://data.cityofchicago.org/resource/4ijn-s7e5.csv?$limit=50000&$order=inspection_id',
}


def sha256(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def number(value):
    if value == '':
        return None
    return float(value)


def make_columns(headers, rows, numeric):
    cols = {name: [] for name in headers}
    for row in rows:
        for name in headers:
            value = row[name]
            if value == '':
                value = None
            if name in numeric:
                value = number(value) if value is not None else None
            cols[name].append(value)
    return {name: {'num': name in numeric, 'v': values}
            for name, values in cols.items()}


def csv_rows(path, delimiter=','):
    with open(path, encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream, delimiter=delimiter)
        headers = reader.fieldnames
        if not headers:
            raise RuntimeError(f'{path}: missing header')
        rows = list(reader)
    return headers, rows


def save(name, columns, source_path, row_count, notes):
    if not columns or not row_count:
        raise RuntimeError(f'{name}: empty dataset')
    os.makedirs(OUT, exist_ok=True)
    arrays = {}
    for key, column in columns.items():
        dtype = pa.float64() if column['num'] else pa.string()
        arrays[key] = pa.array(column['v'], type=dtype)
    table = pa.table(arrays)
    path = f'{OUT}/{name}.zstd3.parquet'
    pq.write_table(table, path, compression='zstd', compression_level=3)
    readback = pq.read_table(path)
    for key, column in columns.items():
        if readback[key].to_pylist() != column['v']:
            raise RuntimeError(f'{name}.{key}: Parquet read-back mismatch')
    with open(f'{OUT}/{name}.cols.json', 'w', encoding='utf-8') as stream:
        json.dump(columns, stream, ensure_ascii=False, separators=(',', ':'))
    item = {
        'url': SOURCES[name],
        'source_file': source_path,
        'source_sha256': sha256(source_path),
        'rows': row_count,
        'columns': len(columns),
        'parquet_zstd3_bytes': os.path.getsize(path),
        'parquet_readback_exact': True,
        'notes': notes,
    }
    print(name, json.dumps(item, ensure_ascii=False), flush=True)
    return item


os.makedirs(OUT, exist_ok=True)
manifest = {}

# GeoNames cities15000: all tab-separated records in the published archive.
geo_zip = f'{DATA}/geonames-cities15000.zip'
with zipfile.ZipFile(geo_zip) as archive:
    names = [name for name in archive.namelist() if name.endswith('cities15000.txt')]
    if len(names) != 1:
        raise RuntimeError(f'Expected one cities15000.txt, found {names!r}')
    with archive.open(names[0]) as raw:
        import io
        text = io.TextIOWrapper(raw, encoding='utf-8', newline='')
        reader = csv.reader(text, delimiter='\t')
        records = list(reader)
if not records or any(len(row) != 19 for row in records):
    raise RuntimeError('GeoNames records are empty or do not have 19 fields')
geo_headers = ['geonameid', 'name', 'asciiname', 'alternatenames', 'latitude',
               'longitude', 'feature_class', 'feature_code', 'country_code',
               'cc2', 'admin1', 'admin2', 'admin3', 'admin4', 'population',
               'elevation', 'dem', 'timezone', 'modification_date']
geo_rows = [dict(zip(geo_headers, row)) for row in records]
geo_num = {'geonameid', 'latitude', 'longitude', 'population', 'elevation', 'dem'}
manifest['geonames_cities15000'] = save(
    'geonames_cities15000', make_columns(geo_headers, geo_rows, geo_num),
    geo_zip, len(records), 'All rows in cities15000.txt; numeric IDs, coordinates, population and elevations stored as float64; blank numeric fields null.')

# USGS all-month feed: all events in the exact downloaded CSV snapshot.
usgs = f'{DATA}/usgs-all-month.csv'
usgs_headers, usgs_rows = csv_rows(usgs)
usgs_num = {'latitude', 'longitude', 'depth', 'mag', 'nst', 'gap', 'dmin', 'rms',
            'horizontalError', 'depthError', 'magError', 'magNst'}
manifest['usgs_all_month'] = save(
    'usgs_all_month', make_columns(usgs_headers, usgs_rows, usgs_num), usgs,
    len(usgs_rows), 'All event rows in the downloaded USGS all_month CSV snapshot; all reported measurement columns stored as float64; blank values null.')

# Chicago Food Inspections: first 50,000 inspection IDs, ordered ascending by ID.
chicago = f'{DATA}/chicago-food-inspections-50000.csv'
chi_headers, chi_rows = csv_rows(chicago)
chi_num = {'inspection_id', 'license_', 'latitude', 'longitude'}
manifest['chicago_food_inspections_50000'] = save(
    'chicago_food_inspections_50000', make_columns(chi_headers, chi_rows, chi_num),
    chicago, len(chi_rows), 'All rows returned by the source query with $limit=50000 and $order=inspection_id; identifiers and coordinates stored as float64, blank numeric fields null.')

with open(f'{OUT}/task-e-sources.json', 'w', encoding='utf-8') as stream:
    json.dump(manifest, stream, indent=2, ensure_ascii=False)

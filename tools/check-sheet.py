"""Synthetic sheet boundary tests, unrelated to model sample counts.

Run python -B -X utf8 tools/check-sheet.py [sheets] [seed].
Python writes and reads each sheet independently. Node checks the shipped WASM.
"""
import csv
from decimal import Decimal
import io
import json
from pathlib import Path
from random import Random
import subprocess
import sys

COUNT = int(sys.argv[1]) if len(sys.argv) > 1 else 2048
SEED = int(sys.argv[2]) if len(sys.argv) > 2 else 36
rng = Random(SEED)
headers = [('编号', '正确值', '旧版', '新版'), ('id', 'expected', 'before', 'after')]
space = ['', ' ', ' \t', '\u3000', '\u00a0', '\n', '\r\n', '\t', '\r']
tokens = ['x', '编', '42', '👩🏽‍🚀', '😀', '，', '𐐷', '𠀀', 'ü', 'ß', 'e\u0301', 'é',
          'ׁש', 'क्षि', '🍓', '\ufeff', '🇨🇳', 'ﬀ', '<img>', '//', '=', '+', "'", '”',
          'a\u2028b', 'c\u2029d', '\u200b', ' ', '　', ',', '\t', '"', '""', '\r', '\n', '\r\n']
invalid_numbers = ['001', '5.', '.05', '+1', '1e', '1..0', 'NaN', 'null', '5 kg',
                   '1,200', '1\t000', 'Infinity', '$1', '1\n2', '1"0', '🧮', '', ' ', '１']


def literal():
    return ''.join(rng.choices(tokens, k=rng.randint(1, 10)))


def padded(value):
    return rng.choice(space) + value + rng.choice(space) if rng.randrange(3) == 0 else value


def numbers():
    # Explicit near-neighbors which a binary64-only comparison could collapse.
    triples = [
        ('13.18', '13.1800', '13.1800000000000001'),
        ('9007199254740993', '90071992547409930e-1', '9007199254740992'),
        ('-0.0', '0e+13', '0.00000000000000001'),
        ('1e-213', '10E-214', '1.0000000000000001e-213'),
        ('1.25E+240', '125e238', '1.24999999999999999e+240')
    ]
    if rng.randrange(2):
        expected, same, different = rng.choice(triples)
    else:
        n = rng.randint(1, 10**rng.randint(1, 28))
        power = rng.randint(-180, 180)
        sign = rng.choice(['-', ''])
        expected = f'{sign}{n}e{power}'
        same = f'{sign}{n}0.00E{power - 1:+d}'
        different = f'{sign}{n+1}e{power}'
    choices = [expected, same, different, '', rng.choice(invalid_numbers)]
    return expected, rng.choice(choices), rng.choice(choices)


def texts():
    expected = rng.choice(['001', '🚀', 'é', 'x', 'e\u0301', 'abc']) + literal()
    choices = [expected, expected, expected+'!', '', literal()]
    return expected, rng.choice(choices), rng.choice(choices)


def matches(kind, expected, value):
    if kind == 'text':
        return expected == value
    try:
        parsed = json.loads(value, parse_float=Decimal, parse_int=Decimal, parse_constant=lambda _: None)
    except json.JSONDecodeError:
        return False
    return isinstance(parsed, Decimal) and parsed == Decimal(expected)


def generate(index):
    # Walk independent combinations, including every dialect even with a small count.
    sep = [',', '\t'][index % 2]
    kind = ['number', 'text'][index // 2 % 2]
    header = headers[index // 4 % 2]
    bom = '\ufeff' if index // 8 % 2 else ''
    quoting = [csv.QUOTE_MINIMAL, csv.QUOTE_ALL][index // 16 % 2]
    eol = ['\r\n', '\r', '\n'][index // 32 % 3]
    raw = []
    records = []
    def write(row):
        # CRLF forces quoting of both CR and LF even when the outer EOL uses only one.
        output = io.StringIO(newline='')
        writer = csv.writer(output, delimiter=sep, quoting=quoting, lineterminator='\r\n')
        writer.writerow(row)
        records.append(output.getvalue()[:-2])
    if rng.randrange(4) == 0:
        records.append('')
    write(header)
    for i in range(rng.randint(3, 13)):
        if rng.randrange(6) == 0:
            records.append('')
        key = ['001', '1'][i] if i < 2 else f'row{i}:' + literal()
        cells = [key, *(numbers() if kind == 'number' else texts())]
        row = [padded(value) for value in cells]
        write(row)
        raw.append(row)
    table = eol.join(records) + rng.choice(['', eol, eol*2])
    reader = csv.reader(io.StringIO(table, newline=''), delimiter=sep, strict=True)
    truth = []
    seen_header = False
    while True:
        physical = reader.line_num + 1
        row = next(reader, None)
        if row is None:
            break
        if not row:
            continue
        if not seen_header:
            assert tuple(row) == header
            seen_header = True
            continue
        assert row == raw[len(truth)]
        key, ref, old, new = [v.strip() for v in row]
        a = matches(kind, ref, old)
        b = matches(kind, ref, new)
        truth.append(dict(line=physical, id=key, expected=ref, before=old, after=new,
                          a=a, b=b, status=(('missed','fixed'),('lost','kept'))[a][b]))
    assert len(truth) == len(raw)
    return dict(index=index, seed=SEED, kind=kind, delimiter=sep, text=bom+table, truth=truth)


if __name__ == '__main__':
    if COUNT < 1:
        raise SystemExit('sheets must be positive')
    # Escape Unicode line separators in NDJSON transport only. Node readline
    # recognizes both characters before JSON.parse restores the original text.
    data = '\n'.join(json.dumps(generate(i), ensure_ascii=False, separators=(',', ':'))
                     .replace('\u2028', r'\u2028').replace('\u2029', r'\u2029') for i in range(COUNT))
    result = subprocess.run(['node', str(Path(__file__).with_suffix('.mjs')), str(COUNT)],
                            input=data.encode('utf-8'))
    raise SystemExit(result.returncode)

import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { at, covers, extend, fromText, only, toggle, toText, type Range, type Selection } from './selection.ts'

const row = (index: number): Range => ({ anchor: [index, 0], head: [index, 2] })

const picture = (selection: Selection) =>
  [0, 1, 2, 3].map(r => [0, 1, 2].map(c => (covers(selection, [r, c]) ? 'x' : '.')).join('')).join(' ')

test('shift extends from the first cell and keeps whole rows whole', () => {
  assert.equal(picture(extend(only(at([2, 1])), at([1, 2]))), '... .xx .xx ...')
  assert.equal(picture(extend(only(row(1)), row(3))), '... xxx xxx xxx')
  assert.equal(picture(extend(only(at([1, 2])), row(2))), '... xxx xxx ...')
  assert.equal(picture(extend(only(at([1, 0])), { anchor: [0, 1], head: [3, 1] })), 'xx. xx. xx. xx.')
})

test('command adds a range and takes the same range away again', () => {
  const two = toggle(only(row(0)), row(2))
  assert.equal(picture(two), 'xxx ... xxx ...')
  assert.equal(picture(toggle(two, row(0))), '... ... xxx ...')
  assert.equal(picture(toggle(only(row(0)), row(0))), 'xxx ... ... ...')
})

test('copied cells come back the same', () => {
  const cell = fc.oneof(fc.string(), fc.string({ unit: fc.constantFrom('"', '\t', '\n', '\r', 'a', ' ') }))
  const table = fc
    .integer({ min: 1, max: 4 })
    .chain(width => fc.array(fc.array(cell, { minLength: width, maxLength: width }), { minLength: 1, maxLength: 4 }))
  fc.assert(
    fc.property(table, rows => assert.deepEqual(fromText(toText(rows)), rows)),
    { numRuns: 2000 }
  )
})

test('reads cells from Excel and leaves JSON alone', () => {
  assert.deepEqual(fromText('a\tb\r\n"c\nd"\t"say ""hi"""\r\n'), [
    ['a', 'b'],
    ['c\nd', 'say "hi"']
  ])
  assert.equal(toText([['{"a": 1}', 'x']]), '{"a": 1}\tx')
})

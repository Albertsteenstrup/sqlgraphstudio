import type { Source } from './source.ts'
import { sample, sqlite } from './sqlite.ts'
import type { Answer, Question } from './sqlite-process.ts'

let source: Source | null = null

async function answer(question: Question) {
  if ('sql' in question) return source?.query(question.sql, question.params)
  source = question.file ? sqlite(Buffer.from(question.file.bytes), question.file.name) : sample()
  return source.catalog()
}

const reply = (message: Answer) => process.send?.(message)

process.on('message', (question: Question) => {
  answer(question).then(
    value => value && reply({ value }),
    (error: Error) => reply({ error: error.message })
  )
})

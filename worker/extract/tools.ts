import { execFile } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** Run a command-line tool with a timeout; output is captured, never interpreted by a shell. */
export async function tool(cmd: string, args: string[], timeoutMs = 120_000): Promise<string> {
  const { stdout } = await run(cmd, args, { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 })
  return stdout
}

/** Create a private temp dir, run fn, always clean up. */
export async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'bmh-'))
  try { return await fn(dir) } finally { await rm(dir, { recursive: true, force: true }) }
}

/** Convert legacy Office formats (.doc, .xls) with LibreOffice to their modern equivalents. */
export async function convertWithLibreOffice(buf: Buffer, ext: string, target: 'docx' | 'xlsx'): Promise<Buffer> {
  return withTempDir(async (dir) => {
    const input = join(dir, `input${ext}`)
    await writeFile(input, buf)
    await tool('soffice', [`-env:UserInstallation=file://${dir}/profile`, '--headless', '--convert-to', target, '--outdir', dir, input], 180_000)
    const out = (await readdir(dir)).find((f) => f.endsWith(`.${target}`))
    if (!out) throw new Error(`Could not convert ${ext} file to ${target}`)
    return readFile(join(dir, out))
  })
}

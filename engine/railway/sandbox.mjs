import { createReadStream, createWriteStream } from 'node:fs'
import { text } from 'node:stream/consumers'
import { pipeline } from 'node:stream/promises'
import { Sandbox, SandboxFailedError, SandboxNotFoundError, SandboxTimeoutError } from 'railway'

async function execute(request) {
  if (request.operation === 'create') {
    const sandbox = await Sandbox.create({ networkIsolation: 'ISOLATED', destroyAfterIdleMinutes: 10 })
    if (sandbox.networkIsolation !== 'ISOLATED' || sandbox.domains.length) {
      await sandbox.destroy()
      throw new Error('Unexpected sandbox network configuration')
    }
    return { id: sandbox.id }
  }

  let sandbox
  try {
    sandbox = await Sandbox.connect(request.id)
  } catch (error) {
    if (request.operation === 'destroy' && error instanceof SandboxNotFoundError) return {}
    throw error
  }

  switch (request.operation) {
    case 'destroy':
      await sandbox.destroy()
      return {}
    case 'upload':
      await sandbox.files.write(request.remote, () => createReadStream(request.local))
      return {}
    case 'exec': {
      const result = await sandbox.exec(request.command, {
        ephemeral: true,
        timeoutSec: request.timeoutSec,
      })
      if (request.recording && !result.timedOut) {
        const { size } = await sandbox.files.stat(request.recording.remote)
        if (size > request.recording.limit) throw new Error('Recording exceeds the transfer limit')
        const contents = await sandbox.files.read(request.recording.remote, { format: 'stream' })
        await pipeline(contents, createWriteStream(request.recording.local))
      }
      return { code: result.exitCode, stdout: result.stdout, stderr: result.stderr, timedOut: result.timedOut }
    }
    default:
      throw new Error('Invalid sandbox operation')
  }
}

// The Python service owns these pipes. Requests and provider credentials stay off the VM.
try {
  const request = JSON.parse(await text(process.stdin))
  const result = await execute(request)
  await new Promise(resolve => process.stdout.write(JSON.stringify(result), resolve))
  process.exit(0)
} catch (error) {
  const failure = { error: error?.name ?? 'Error' }
  if (error instanceof SandboxFailedError || error instanceof SandboxTimeoutError) failure.sandboxId = error.id
  await new Promise(resolve => process.stdout.write(JSON.stringify(failure), resolve))
  process.exit(1)
}

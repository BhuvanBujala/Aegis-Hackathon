import { createReadStream, createWriteStream } from 'node:fs'
import { text } from 'node:stream/consumers'
import { pipeline } from 'node:stream/promises'
import { Sandbox, SandboxFailedError, SandboxNotFoundError, SandboxTimeoutError } from 'railway'

const OPTIONS = { networkIsolation: 'ISOLATED', destroyAfterIdleMinutes: 10 }

/** Boot from the saved runner image when there is one. Any problem with it only costs a new build. */
async function create(checkpoint) {
  try {
    const checkpoints = await Sandbox.checkpoints()
    if (checkpoints.some(item => item.key === checkpoint)) {
      return { sandbox: await Sandbox.create(checkpoint, OPTIONS), saved: true }
    }
  } catch (error) {
    if (error instanceof SandboxFailedError || error instanceof SandboxTimeoutError) {
      await Sandbox.connect(error.id).then(failed => failed.destroy()).catch(() => {})
    }
  }
  return { sandbox: await Sandbox.create(OPTIONS), saved: false }
}

async function execute(request) {
  if (request.operation === 'create') {
    const { sandbox, saved } = await create(request.checkpoint)
    if (sandbox.networkIsolation !== 'ISOLATED' || sandbox.domains.length) {
      await sandbox.destroy()
      throw new Error('Unexpected sandbox network configuration')
    }
    return { id: sandbox.id, saved }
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
    case 'checkpoint':
      await sandbox.checkpoint(request.checkpoint)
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

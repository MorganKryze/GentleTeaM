// now-facts, lock: The exclusive lock a card answer and a sheet write take: made with `wx`, freed
// when its holder is gone or 30 s old.
import { readSync, readlinkSync, lstatSync, fstatSync, writeFileSync, renameSync, unlinkSync, linkSync, openSync, closeSync, constants } from 'node:fs'
import { now } from './core.mjs'

// The pid namespace this run's pid means something in: on Linux its own, read from /proc (null when
// unreadable); elsewhere, with none, the platform's name.
export const PIDNS = process.platform !== 'linux' ? process.platform : (() => { try { return readlinkSync('/proc/self/ns/pid') } catch { return null } })()
// The lock, made exclusively ('wx': never through a link) with `<pid> <PIDNS>` in it: its inode, or
// null when it is there already; any other error throws, the lock it made removed.
export function lockTake(lock) {
  let fd
  try { fd = openSync(lock, 'wx') } catch (e) { if (e.code === 'EEXIST') return null; throw e }
  try { writeFileSync(fd, `${process.pid} ${PIDNS ?? '?'}`); return fstatSync(fd).ino } catch (e) { try { unlinkSync(lock) } catch {} throw e } finally { closeSync(fd) }
}
// A lock left by a killed run: a regular file whose mtime is LOCK ms or more before the run's time,
// or whose pid is gone (ESRCH) when the namespace it names is this run's PIDNS. A pid means nothing
// in another namespace (a sandbox may run each command in a new one): such a lock frees by age
// alone. A link, a FIFO or a folder never is stale. It is moved aside by a rename and removed only
// when it is still the file judged stale, else put back: true when removed.
export const LOCK = 30000
export function lockFree(lock) {
  let fd, st, body
  try { fd = openSync(lock, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK) } catch { return false }
  try {
    st = fstatSync(fd)
    if (!st.isFile()) return false
    const b = Buffer.alloc(64)
    body = b.toString('latin1', 0, readSync(fd, b, 0, b.length, 0))
  } catch { return false } finally { closeSync(fd) }
  const m = /^([1-9]\d{0,9}) (\S+)$/.exec(body)
  let gone = false
  if (m && m[2] === PIDNS) try { process.kill(+m[1], 0) } catch (e) { gone = e.code === 'ESRCH' }
  if (!gone && now - st.mtimeMs < LOCK) return false
  const aside = `${lock}.${process.pid}.stale`
  try { renameSync(lock, aside) } catch { return false }
  try {
    if (lstatSync(aside).ino === st.ino) return true
    try { linkSync(aside, lock) } catch {}
    return false
  } finally { try { unlinkSync(aside) } catch {} }
}

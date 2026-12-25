const AT_HOME = /^((\d+\.){3}\d+|\[.*\]|[^.]+|.*\.(local|lan|home|internal))$/i
const HOST = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*|\[[0-9a-f:.]+\])$/i

/**
 * The server part of a link or of what someone typed, such as https://watch.example.com, or null.
 * Without http or https in front, names on the internet get https, so a password never goes out readable by accident.
 */
export function addressOf(text: string | null | undefined): string | null {
  const [, said, rest] = text?.trim().match(/^(?:([a-z]+):\/\/)?([^/?#]+)/i) ?? []
  if (!rest || !said && text!.includes("://")) return null
  const [, host, port] = rest.match(/^(.*?)(?::(\d*))?$/)!
  const scheme = said?.toLowerCase() ?? (AT_HOME.test(host) ? "http" : "https")
  if (!/^https?$/.test(scheme) || !HOST.test(host) || Number(port) > 65535) return null
  return `${scheme}://${host.toLowerCase()}${!port || Number(port) === (scheme === "https" ? 443 : 80) ? "" : ":" + Number(port)}`
}

/** Where Binjy answers, after any redirects, or null if something else does. Throws when nothing answers. */
export async function findBinjy(address: string): Promise<string | null> {
  const late = new AbortController(), timer = setTimeout(() => late.abort(), 8000)
  try {
    const answer = await fetch(address + "/api/auth/options", {signal: late.signal})
    const options = answer.ok ? await answer.json().catch(() => null) : null
    return options && "setup" in options ? addressOf(answer.url) : null
  } finally { clearTimeout(timer) }
}

/**
 * Best-effort PDF text extraction for Graphify.
 *
 * Handles PDFs whose text is stored as literal or hex strings in uncompressed
 * or FlateDecode content streams. It is not a full PDF parser: scanned PDFs,
 * custom encodings, encrypted files, and text drawn as vector paths are not
 * recovered. The result is useful for search and summaries, not for layout.
 */
import { inflateRawSync, inflateSync } from 'node:zlib'

function decodePdfLiteral(text) {
  let output = ''
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index]
    if (ch !== '\\') {
      output += ch
      continue
    }
    index += 1
    if (index >= text.length) break
    const escaped = text[index]
    if (escaped === 'n') output += '\n'
    else if (escaped === 'r') output += '\r'
    else if (escaped === 't') output += '\t'
    else if (escaped === 'b') output += '\b'
    else if (escaped === 'f') output += '\f'
    else if (escaped === '(' || escaped === ')' || escaped === '\\') output += escaped
    else if (escaped === '\r') {
      if (text[index + 1] === '\n') index += 1
    } else if (escaped === '\n') {
      /* line continuation */
    } else if (escaped >= '0' && escaped <= '7') {
      let octal = escaped
      for (let count = 0; count < 2 && index + 1 < text.length && text[index + 1] >= '0' && text[index + 1] <= '7'; count += 1) {
        index += 1
        octal += text[index]
      }
      output += String.fromCharCode(Number.parseInt(octal, 8))
    } else {
      output += escaped
    }
  }
  return output
}

function scanPdfStrings(content) {
  const strings = []
  for (let index = 0; index < content.length; index += 1) {
    const ch = content[index]
    if (ch === '(') {
      let depth = 1
      let cursor = index + 1
      let literal = ''
      while (cursor < content.length && depth > 0) {
        const current = content[cursor]
        if (current === '\\') {
          literal += current
          cursor += 1
          if (cursor < content.length) literal += content[cursor]
          cursor += 1
          continue
        }
        if (current === '(') depth += 1
        else if (current === ')') {
          depth -= 1
          if (depth === 0) {
            cursor += 1
            break
          }
        }
        literal += current
        cursor += 1
      }
      strings.push(decodePdfLiteral(literal))
      index = cursor - 1
      continue
    }
    if (ch === '<' && content[index + 1] !== '<') {
      const end = content.indexOf('>', index + 1)
      if (end > index + 1) {
        const hex = content.slice(index + 1, end).replace(/[^0-9a-fA-F]/g, '')
        if (hex.length >= 2) {
          const bytes = []
          for (let offset = 0; offset + 1 < hex.length; offset += 2) {
            bytes.push(Number.parseInt(hex.slice(offset, offset + 2), 16))
          }
          if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
            let decoded = ''
            for (let offset = 2; offset + 1 < bytes.length; offset += 2) {
              decoded += String.fromCharCode((bytes[offset] << 8) | bytes[offset + 1])
            }
            strings.push(decoded)
          } else {
            strings.push(Buffer.from(bytes).toString('latin1'))
          }
        }
        index = end
      }
    }
  }
  return strings
}

function extractFromContent(content) {
  if (typeof content !== 'string' || content.length < 4) return ''
  if (!/\b(?:BT|Tj|TJ|Td|TD)\b/.test(content)) return ''
  const strings = scanPdfStrings(content)
  if (strings.length === 0) return ''
  const text = strings
    .join(' ')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length >= 8 ? text : ''
}

export function extractPdfText(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return ''
  const raw = buffer.toString('latin1')
  if (!raw.startsWith('%PDF-')) return ''
  const chunks = []
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g
  for (const match of raw.matchAll(streamRe)) {
    const encoded = Buffer.from(match[1], 'latin1')
    let decoded = null
    try { decoded = inflateSync(encoded) } catch { decoded = null }
    if (decoded === null) {
      try { decoded = inflateRawSync(encoded) } catch { decoded = null }
    }
    if (decoded === null) decoded = encoded
    const content = decoded.toString('latin1')
    const text = extractFromContent(content)
    if (text.length > 0) chunks.push(text)
    if (chunks.join(' ').length > 180000) break
  }
  return chunks.join(' ').replace(/\s+/g, ' ').trim().slice(0, 200000)
}

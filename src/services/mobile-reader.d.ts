export function proofReader(): {
  replay: (
    data: unknown,
    prior?: unknown
  ) => { id: string; seal: string; status: string; order?: string[]; holders?: string[]; waiting?: string[] }
  checkEd: (key: string, message: Uint8Array, signature: string) => boolean
  sha: (input: Uint8Array) => string
  utf8: (text: string) => Uint8Array
}

/** Artifacts に載せ、gh で読み戻しても中身が変わらない JSON の 1 行。文に書かれた「\u0007」は、そのままだと gh が制御文字とみなして書き換える。 */
export function jsonLine(value: unknown): string {
  return JSON.stringify(value).replaceAll("\\\\", "\\u005c").replace(/[<>\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

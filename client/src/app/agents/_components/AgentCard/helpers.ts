/** Short chip text: the model without its vendor prefix ("deepseek/…"); the
 *  full id is the tooltip. */
export function modelLabel(model: string): string {
  const i = model.indexOf("/");
  return i === -1 ? model : model.slice(i + 1);
}

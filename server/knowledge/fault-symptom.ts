/** Match the observation in a fault-table row independently of its causes and remedies. */
export function normalizeFaultSymptom(text: string): string {
  let symptom = text.replace(/拖拉机|整机序列号/g, ' ').replace(/(?:发动机)?熄火后/g, '停机后');
  if (/悬挂|农具/.test(symptom)) {
    symptom = symptom.replace(/悬挂架/g, '悬挂')
      .replace(/(?:快速|很快)(?:下沉|下降)|(?:下沉|下降)(?:速度)?(?:过快|太快|很快)/g, '下降过快');
  }
  return symptom;
}

export function faultSymptomPhrases(query: string): string[] {
  return [...new Set(Array.from(normalizeFaultSymptom(query).matchAll(/(?=([\p{Script=Han}]{3}))/gu), match => match[1]))];
}

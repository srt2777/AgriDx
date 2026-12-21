/** The speaker explicitly moves to another vehicle. A part, fluid or tyre
 * change on the same machine is not a request to detach its profile. */
export function changesMachine(value: string): boolean {
  return /(?:另(?:外)?一台|换一台|现在换成|(?:另外|另|换)(?:一?[辆个]|台)(?:拖拉机|车(?!轮|胎|桥|灯|门|轴|身|架|速|厢)|机器|设备)|换个(?:拖拉机|机器|设备)|换车(?:了|问|看|查|说|咨询|，|,|。|$))/.test(value);
}

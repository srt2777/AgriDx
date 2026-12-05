import assert from 'node:assert/strict';
import { configureIndexedModels, resolveScope } from './server/knowledge/scope.ts';
configureIndexedModels([{source:'2025r.md',heading:'2025R',text:'',brand:'约翰迪尔',models:['2025R'],version:'OMTR153282 K5 北美版'}]);
const ctx={brand:'约翰迪尔',model:'2025R',machineType:'拖拉机'};
const fixed=[
  '离车前锁止驻车机构，机器无人时要取钥匙吗？',
  '移动前怎么确认行驶路径无人？',
  '确认作业区内无人时才起步吗？',
  '倒车前确认车辆后方无人在场',
  '停在无人看管的位置需要拔钥匙吗？',
];
const electric=[
  '无人驾驶拖拉机怎么自动驶离？',
  '新能源拖拉机怎样驻车？',
  '附近无人驾驶设备怎样控制？',
];
for (const phrase of fixed) {
  assert.equal(resolveScope('约翰迪尔 2025R OMTR153282 K5 '+phrase,ctx).electric,false,phrase);
}
for (const phrase of electric) {
  assert.equal(resolveScope(phrase,ctx).electric,true,phrase);
}
console.log({ordinarySafetyQueries:fixed.length,vehicleCategoryQueries:electric.length});

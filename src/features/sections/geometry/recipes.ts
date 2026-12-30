import { engine } from './engine';
import { motor } from './motor';
import { board } from './electronics';
import { battery } from './battery';
import { filter, valve } from './hydraulics';
import { hub, wheel } from './hub';
import { consoleUnit } from './controls';
import { starter, cooling } from './auxiliaries';
import { fastener } from './fastener';
import { harness } from './harness';
import { navigation, radar } from './guidance';
import { distribution } from './distribution';
import { cylinder } from './cylinder';

export const recipes = {
  engine, motor, board, battery, filter, valve, hub, wheel, console: consoleUnit,
  starter, cooling, fastener, harness, navigation, radar, distribution, cylinder,
} satisfies Record<import('../../../../shared/section-parts').Section, import('./parts').Assembly>;

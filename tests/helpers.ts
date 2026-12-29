import { Builder } from '../src/core/project/builder';
import { defaultSettings, type CustomDef, type SimSettings } from '../src/core/project/model';
import { Simulator } from '../src/core/sim/simulator';
export const sim = (b: Builder, s: Partial<SimSettings> = {}, customs: Record<string, CustomDef> = b.customs, damage = {}) => new Simulator({ circuit: b.c, customs, damage, settings: { ...defaultSettings(), ...s } });
export const read = (s: Simulator, id: string, t: string) => { const l = s.logic(s.nodeOf(id, t)); return l.b ? (l.a & l.b ? 'X' : 'Z') : l.a >>> 0; };
export const us = 1e3, ms = 1e6, sec = 1e9;
export { Builder };

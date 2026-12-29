// Instellingen en toegang: wie mag een spel klaarzetten, en hoe vaak mag iemand het proberen.
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';

/** Home Assistant schrijft de instellingen naar /data/options.json; elders gelden omgevingsvariabelen. */
export async function readOptions(file = process.env.OPTIONS_FILE) {
  let ha = {};
  if (file) {
    try { ha = JSON.parse(await readFile(file, 'utf8')); } catch (e) { console.error(`Instellingen lezen mislukt: ${e.message}`); }
  }
  let publicUrl = String(ha.adres || process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (publicUrl && !/^https?:\/\//i.test(publicUrl)) publicUrl = `https://${publicUrl}`;
  return { homeAssistant: !!file, publicUrl, password: String(ha.wachtwoord || process.env.HOST_PASSWORD || '') };
}

const digest = (s) => createHash('sha256').update(s).digest();
export const sameSecret = (a, b) => timingSafeEqual(digest(a), digest(b));

/** Komt dit verzoek via Cloudflare of een andere proxy binnen? */
export const isPublic = (req) => !!(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']);

/** Achter Cloudflare is het afzenderadres dat van de tunnel, dus dan telt de kop. */
export const clientIp = (req) => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress);

/** Hoogstens `max` keer per periode, per sleutel. */
export class Limiter {
  constructor(max, windowMs) {
    this.max = max;
    this.windowMs = windowMs;
    this.hits = new Map();
  }

  recent(key) {
    const after = Date.now() - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > after);
    if (list.length) this.hits.set(key, list); else this.hits.delete(key);
    return list;
  }

  full(key) { return this.recent(key).length >= this.max; }

  add(key) {
    if (this.hits.size > 5000) for (const k of [...this.hits.keys()]) this.recent(k);
    this.hits.set(key, [...this.recent(key), Date.now()]);
  }
}

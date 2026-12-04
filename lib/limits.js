'use strict';

/**
 * Per-IP guards for the raw TCP catchers (SMTP, SMPP), where express-rate-limit doesn't apply.
 * Without them, one client can hold every connection slot or guess passwords forever.
 */

/**
 * The bucket a client counts against: IPv4-mapped IPv6 as plain IPv4, and IPv6 by /64,
 * since one host usually holds a whole /64 and could otherwise rotate through it.
 */
const ipKey = (address = '') => {
  const ip = String(address).replace(/^::ffff:(?=\d+\.)/i, '').split('%')[0];
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = [...h, ...Array(Math.max(8 - h.length - t.length, 0)).fill('0'), ...t];
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
};

/** Concurrent connections, per IP and in total. */
const createConnectionLimiter = ({ perIp, total }) => {
  const open = new Map();
  let count = 0;
  return {
    /** Reserves a slot; false when the IP or the server is full. */
    tryOpen(address) {
      const ip = ipKey(address);
      const n = open.get(ip) || 0;
      if (n >= perIp || count >= total) return false;
      open.set(ip, n + 1);
      count += 1;
      return true;
    },
    close(address) {
      const ip = ipKey(address);
      const n = open.get(ip) || 0;
      if (n <= 0) return;
      if (n === 1) open.delete(ip);
      else open.set(ip, n - 1);
      count -= 1;
    },
  };
};

/** Failed logins per IP in a fixed window; the IP is refused once it reaches `max`. */
const MAX_TRACKED = 10_000;

const createFailureLimiter = ({ max, windowMs }) => {
  const failures = new Map();
  const current = (ip) => {
    const entry = failures.get(ip);
    if (entry && Date.now() < entry.resetAt) return entry;
    failures.delete(ip);
    return null;
  };
  return {
    blocked: (address) => (current(ipKey(address))?.count ?? 0) >= max,
    fail(address) {
      const ip = ipKey(address);
      // Bounded memory and O(1) under many source IPs: forget the oldest-tracked IP.
      if (!failures.has(ip) && failures.size >= MAX_TRACKED) {
        failures.delete(failures.keys().next().value);
      }
      const entry = current(ip) || { count: 0, resetAt: Date.now() + windowMs };
      entry.count += 1;
      failures.set(ip, entry);
    },
  };
};

module.exports = { ipKey, createConnectionLimiter, createFailureLimiter };

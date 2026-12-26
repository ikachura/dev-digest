import net from 'node:net';
import { afterAll, afterEach } from 'vitest';

/**
 * Vitest setup file: a test that opens a connection fails. The patch is on the socket and not
 * on `fetch`, because the OpenAI SDK here does not use the global `fetch`. Each attempt is
 * also recorded: the executor and the review engine catch errors, so throwing is not enough.
 */
const attempts: string[] = [];

net.Socket.prototype.connect = function (...args: unknown[]): never {
  // `net.connect` passes its arguments as one array.
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const target =
    typeof first === 'object' && first !== null
      ? [Reflect.get(first, 'host'), Reflect.get(first, 'port') ?? Reflect.get(first, 'path')]
      : args.slice(0, 2);
  attempts.push(target.filter((part) => part != null).join(':'));
  throw new Error(`Network is off in this suite: ${attempts[attempts.length - 1]}`);
};

function failOnAttempts() {
  const seen = attempts.splice(0);
  if (seen.length > 0) throw new Error(`The test opened a connection: ${seen.join(', ')}`);
}

afterEach(failOnAttempts);
// For a request that starts after its test has ended.
afterAll(failOnAttempts);

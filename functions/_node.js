// Fournit les modules Node (crypto, Buffer) au code partagé, avec l'option nodejs_compat de Cloudflare.
import nodeCrypto from 'node:crypto';
import { Buffer } from 'node:buffer';
globalThis.__nodeCrypto = nodeCrypto;
if (!globalThis.Buffer) globalThis.Buffer = Buffer;

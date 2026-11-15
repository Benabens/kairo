/**
 * L'état chiffré, dans le bucket Railway `kairo-sentinelle-state` (S3, adresses « virtual-hosted »,
 * identifiants par références de variables : personne ne les recopie). Sans bucket ou sans clé,
 * un état en mémoire : le passage tourne, mais chaque passage repart d'une série vide, donc
 * n'alerte jamais avec `SENTINELLE_FAILS_BEFORE_ALERT` ≥ 2 (seul le résumé du jour, à son heure,
 * montre les échecs) et refait ses sessions par e-mail — c'est dit dans l'étape `history`.
 */
import { AwsClient } from "aws4fetch";
import type { Config } from "./config.js";
import { decryptState, emptyState, encryptState, type State } from "./state.js";

export interface Store {
  readonly durable: boolean;
  load(): Promise<State>;
  save(state: State): Promise<void>;
}

const OBJECT_KEY = "sentinelle/state-v1.bin";

export class BucketStore implements Store {
  readonly durable = true;
  private readonly aws: AwsClient;
  private readonly objectUrl: string;

  constructor(
    bucket: NonNullable<Config["bucket"]>,
    private readonly key: Buffer,
  ) {
    this.aws = new AwsClient({
      accessKeyId: bucket.accessKeyId,
      secretAccessKey: bucket.secretAccessKey,
      region: bucket.region,
      service: "s3",
    });
    const endpoint = new URL(bucket.endpoint);
    this.objectUrl = `${endpoint.protocol}//${bucket.name}.${endpoint.host}/${OBJECT_KEY}`;
  }

  async load(): Promise<State> {
    const res = await this.aws.fetch(this.objectUrl, { method: "GET", signal: AbortSignal.timeout(15_000) });
    if (res.status === 404) return emptyState();
    if (!res.ok) throw new Error(`bucket : lecture ${res.status}`);
    try {
      return decryptState(Buffer.from(await res.arrayBuffer()), this.key);
    } catch {
      // Clé changée ou objet abîmé : on repart de zéro plutôt que de s'arrêter.
      return emptyState();
    }
  }

  async save(state: State): Promise<void> {
    const body = new Uint8Array(encryptState(state, this.key));
    const res = await this.aws.fetch(this.objectUrl, {
      method: "PUT",
      body,
      headers: { "content-type": "application/octet-stream" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`bucket : écriture ${res.status}`);
  }
}

export class MemoryStore implements Store {
  readonly durable = false;
  constructor(private state: State = emptyState()) {}
  async load(): Promise<State> {
    return structuredClone(this.state);
  }
  async save(state: State): Promise<void> {
    this.state = structuredClone(state);
  }
}

export function storeFor(cfg: Config): Store {
  return cfg.bucket && cfg.stateKey ? new BucketStore(cfg.bucket, cfg.stateKey) : new MemoryStore();
}

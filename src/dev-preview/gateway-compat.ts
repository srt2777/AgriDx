export interface GatewayIdentity { gatewayVersion?: string; schemaVersion?: number; capabilities?: Record<string, boolean>; gatewaySourceHash?: string | null }
type Requirements = { minimumSchema: number; capabilities: string[] };

export function gatewayCompatibility(gateway: GatewayIdentity | null | undefined, requirements: Requirements) {
  if (!gateway || !Number.isSafeInteger(gateway.schemaVersion)) return { status: 'unknown' } as const;
  if (Number(gateway.schemaVersion) < requirements.minimumSchema) return { status: 'schema' } as const;
  if (!gateway.capabilities) return { status: 'unknown' } as const;
  const missing = requirements.capabilities.filter(key => gateway.capabilities?.[key] !== true);
  return missing.length ? { status: 'missing', missing } as const : { status: 'ready' } as const;
}

export function gatewayMeetsRequirements(gateway: GatewayIdentity | null | undefined, requirements: Requirements): boolean {
  return gatewayCompatibility(gateway, requirements).status === 'ready';
}

export function gatewayHashStatus(gateway: GatewayIdentity | null | undefined, expected: string): 'match' | 'mismatch' | 'unknown' {
  if (!gateway?.gatewaySourceHash || !/^[a-f0-9]{64}$/.test(gateway.gatewaySourceHash) || !/^[a-f0-9]{64}$/.test(expected)) return 'unknown';
  return gateway.gatewaySourceHash === expected ? 'match' : 'mismatch';
}

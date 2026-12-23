import { CmsError } from "@tanstack/cms-core";
import {
  identityProofSchema,
  incomingEnvelopeSchema,
  verifiedMarketingConsentSchema,
  sourceContextSchema,
} from "./incoming-model.ts";
import type {
  SourceContext,
  VerifiedMarketingConsent,
  VerifiedIdentityProof,
} from "./incoming-model.ts";
import { acceptIncoming, recordSourceMarketingConsent } from "./incoming.ts";
import type { IncomingReceipt } from "./incoming.ts";

export interface IncomingSourceScope {
  siteId: string;
  sourceId: string;
  instanceId: string;
}

export interface IncomingSourceAdapterOptions {
  /** A configured integration family key, never read from the incoming request. */
  sourceId: string;
  /** A configured connection identity, never read from the incoming request. */
  instanceId: string;
  /** Authenticate the original request and return only host-resolved site plus normalized activity. */
  verifyRequest: (request: Request) => unknown;
  /** Resolve current source state from host-owned configuration. */
  getSourceState: (
    scope: IncomingSourceScope,
  ) => "active" | "revoked" | Promise<"active" | "revoked">;
}

export interface IncomingSourceAdapter {
  receive(request: Request): Promise<IncomingReceipt>;
}

export type IncomingIdentityProofVerifier = (
  request: Request,
  scope: IncomingSourceScope,
) => unknown;

export type IncomingMarketingConsentVerifier = (
  request: Request,
  scope: IncomingSourceScope,
) => unknown;

/** Verify and strictly normalize source proof from the original server request. */
export async function verifyIncomingIdentityProof(
  request: Request,
  scope: IncomingSourceScope,
  verify: IncomingIdentityProofVerifier,
): Promise<VerifiedIdentityProof> {
  try {
    return identityProofSchema.parse(
      await verify(request, {
        siteId: scope.siteId,
        sourceId: scope.sourceId,
        instanceId: scope.instanceId,
      }),
    );
  } catch {
    throw new CmsError("Source identity proof could not be verified.", "FORBIDDEN");
  }
}

/** Verify a consent event from the original request and configured source scope. */
export async function verifyIncomingMarketingConsent(
  request: Request,
  scope: IncomingSourceScope,
  verify: IncomingMarketingConsentVerifier,
): Promise<VerifiedMarketingConsent> {
  try {
    return verifiedMarketingConsentSchema.parse(
      await verify(request, {
        siteId: scope.siteId,
        sourceId: scope.sourceId,
        instanceId: scope.instanceId,
      }),
    );
  } catch {
    throw safeSourceDenial();
  }
}

/** Record verified source consent against the contact selected by its active identity link. */
export async function recordVerifiedMarketingConsent(
  request: Request,
  scope: IncomingSourceScope,
  verify: IncomingMarketingConsentVerifier,
  getSourceState: IncomingSourceAdapterOptions["getSourceState"],
) {
  let source: SourceContext;
  try {
    const state = await getSourceState(scope);
    source = sourceContextSchema.parse({ ...scope, state });
  } catch {
    throw safeSourceDenial();
  }
  if (source.state !== "active") {
    throw safeSourceDenial();
  }
  const verified = await verifyIncomingMarketingConsent(request, scope, verify);
  return recordSourceMarketingConsent(source, verified, async (current) => {
    try {
      return (
        (await getSourceState({
          siteId: current.siteId,
          sourceId: current.sourceId,
          instanceId: current.instanceId,
        })) === "active"
      );
    } catch {
      return false;
    }
  });
}

function safeSourceDenial(): CmsError {
  return new CmsError("Incoming source request could not be verified.", "FORBIDDEN");
}

export function createIncomingSourceAdapter(
  options: IncomingSourceAdapterOptions,
): IncomingSourceAdapter {
  if (
    options.sourceId === "native-form" ||
    options.sourceId === "csv-import" ||
    options.sourceId === "native-store"
  ) {
    throw new TypeError("The source is reserved for native CRM workflows.");
  }
  if (typeof options.verifyRequest !== "function" || typeof options.getSourceState !== "function") {
    throw new TypeError("Incoming source verification and state callbacks are required.");
  }
  sourceContextSchema.parse({
    siteId: "configured-source",
    sourceId: options.sourceId,
    instanceId: options.instanceId,
    state: "active",
  });
  return Object.freeze({
    async receive(request: Request) {
      let source: SourceContext;
      let envelope: ReturnType<typeof incomingEnvelopeSchema.parse>;
      try {
        // The host verifier receives the original request before this adapter reads any body.
        const verified = await options.verifyRequest(request);
        envelope = incomingEnvelopeSchema.parse(verified);
        const state = await options.getSourceState({
          siteId: envelope.siteId,
          sourceId: options.sourceId,
          instanceId: options.instanceId,
        });
        source = sourceContextSchema.parse({
          siteId: envelope.siteId,
          sourceId: options.sourceId,
          instanceId: options.instanceId,
          state,
        });
      } catch {
        throw safeSourceDenial();
      }
      if (source.state !== "active") {
        throw safeSourceDenial();
      }
      return acceptIncoming(source, envelope, async (scope) => {
        return (
          (await options.getSourceState({
            siteId: scope.siteId,
            sourceId: scope.sourceId,
            instanceId: scope.instanceId,
          })) === "active"
        );
      });
    },
  });
}

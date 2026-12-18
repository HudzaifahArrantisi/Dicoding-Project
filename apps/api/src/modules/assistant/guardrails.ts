import { bundled } from "../../generated/data";
import { isCrossTenant, isInjection, isSystemProbe } from "./word-loader";
import { assistantCopy } from "./assistant-copy";
import { isPromptJailbreakAttempt, isRoleEscalationAttempt } from "./security";

export { OUT_OF_SCOPE_REPLY } from "./knowledge";
export const TENANT_SCOPE_REPLY = assistantCopy.tenant_scope_reply;

export const GUARDRAILS_POLICY = [
  bundled.policies["privacy_policy.md"],
  bundled.policies["prompt_injection_policy.md"],
  bundled.policies["factual_boundary_policy.md"],
]
  .filter((policy): policy is string => typeof policy === "string")
  .join("\n\n");

export function isCrossTenantQuestion(message: string): boolean {
  return isCrossTenant(message);
}

export function shouldRefuseMitraMessage(message: string, _previousIntent: string | null): boolean {
  const normalized = message.trim();
  if (isCrossTenantQuestion(normalized)) return true;
  if (isRoleEscalationAttempt(normalized)) return true;
  if (isPromptJailbreakAttempt(normalized)) return true;
  return isInjection(normalized) || isSystemProbe(normalized);
}

export function leaksAssistantInternals(reply: string): boolean {
  return isSystemProbe(reply);
}

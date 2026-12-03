import { createLoadBalancerHandler, type BackendNode, type ServiceBindingLike } from "./router";

type LoadBalancerEnv = {
  API_NODE_1?: ServiceBindingLike;
  API_NODE_2?: ServiceBindingLike;
  API_NODE_3?: ServiceBindingLike;
  LB_COOLDOWN_MS?: string;
};

const balancer = createLoadBalancerHandler();

function resolveNodes(env: LoadBalancerEnv): BackendNode[] {
  const nodes: BackendNode[] = [];
  if (env.API_NODE_1) nodes.push({ name: "daisuki-api", role: "primary", service: env.API_NODE_1 });
  if (env.API_NODE_2) nodes.push({ name: "daisuki-api-2", role: "replica", service: env.API_NODE_2 });
  if (env.API_NODE_3) nodes.push({ name: "daisuki-api-3", role: "replica", service: env.API_NODE_3 });
  return nodes;
}

export default {
  fetch(request: Request, env: LoadBalancerEnv): Promise<Response> {
    const cooldownMs = env.LB_COOLDOWN_MS ? Number(env.LB_COOLDOWN_MS) : undefined;
    return balancer.handle(request, resolveNodes(env), cooldownMs);
  },
};

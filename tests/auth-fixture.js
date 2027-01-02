import { WorkerEntrypoint } from "cloudflare:workers";

export class AuthService extends WorkerEntrypoint {
  async verifySession(input) {
    if (input.clientId !== "echo1017" || input.clientSecret !== this.env.APP_SECRET) {
      return { ok: false, error: { code: "invalid_client", message: "invalid_client" } };
    }
    const personal = input.sessionToken === this.env.USER_TOKEN;
    if (!personal && input.sessionToken !== this.env.SESSION_TOKEN) {
      return { ok: false, error: { code: "unauthenticated", message: "unauthenticated" } };
    }
    return {
      ok: true,
      data: {
        user: {
          id: personal ? "local-user" : "local-id",
          username: "local-admin",
          displayName: "Local admin",
          avatar: null,
          appId: "echo1017",
          role: personal ? "user" : "admin",
          permissions: [],
          sessionExpiresAt: Math.floor(Date.now() / 1000) + 3600,
        },
      },
    };
  }
}

export default { fetch() { return new Response("Test auth service"); } };

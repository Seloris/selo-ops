# Phone access

Selo Ops runs on your machine and listens on the loopback address only. To open it from your phone, put both devices on a private VPN, [Tailscale](https://tailscale.com), and let `tailscale serve` publish the front over HTTPS to your tailnet alone. The VPN is the only access control: Selo Ops has no sign-in of its own, so whoever is on your tailnet can use it.

These steps are yours to run: nothing here installs or configures Tailscale, and this setup has not been tried end to end.

## What Selo Ops checks

- The API listens on `127.0.0.1` and answers only requests addressed to `localhost`, `127.0.0.1`, `[::1]`, the machine's name, or a name listed in `SELO_OPS_ALLOWED_HOSTS`, whatever the port.
- A request that changes something (anything but `GET`) and carries an `Origin` header must come from a page served under one of those names. A request without `Origin` (curl, a script) is accepted.
- The front's dev and demo servers (Vite) refuse unknown names too ("Blocked request. This host is not allowed"); they read the same `SELO_OPS_ALLOWED_HOSTS`.

So one variable opens both: the phone's browser reaches the front under the tailnet name, and the front's `/api` proxy forwards that name and the page's origin to the API.

## Steps

1. Install Tailscale on the machine and on the phone, and sign in to the same tailnet on both.
2. In the Tailscale admin console, under DNS, turn on MagicDNS and HTTPS certificates.
3. Find the machine's full tailnet name, such as `my-pc.tail1234.ts.net`: the admin console's Machines page, or the URL `tailscale serve status` prints once step 6 runs. The full name, not the short one (`my-pc`), and without a trailing dot (the `DNSName` of `tailscale status --json` ends with one).
4. Set the variable to that name, in the environment you start Selo Ops from (several names: comma-separated, no space needed):

   ```powershell
   # PowerShell, this terminal only
   $env:SELO_OPS_ALLOWED_HOSTS = "my-pc.tail1234.ts.net"
   # or for good, for new terminals
   setx SELO_OPS_ALLOWED_HOSTS "my-pc.tail1234.ts.net"
   ```

   ```sh
   export SELO_OPS_ALLOWED_HOSTS=my-pc.tail1234.ts.net
   ```

5. Start Selo Ops from that environment, so the API and the front both inherit it: `npm run app` at the root (or `/selo-flow:run`; restart it if it was already running). The front is on port 5173 on slot 0, the port + 10 per slot (5183, 5193, …); the demo, `npm run app:demo`, on 5181.
6. Publish the front to the tailnet, HTTPS on port 443, in the background:

   ```sh
   tailscale serve --bg http://localhost:5173
   ```

   Use the front's port of your slot, or 5181 for the demo. With the desktop app, publish `http://localhost:3901` once: the app answers there in « Build », with the built interface, and in « Dev », with the dev front (`desktop` BR-04). « Build » is the one for the phone: compressed, and kept by the browser until the next version. Set the variable with `setx`, then quit and restart the app, whose servers inherit its environment. On Windows, Vite listens on `[::1]` only, not on `127.0.0.1` (the app in « Build » listens on both): give the target as `http://localhost:{port}`, never a bare port (which means `127.0.0.1`). This target is the first thing to check on the first try: if the phone gets a 502, Tailscale reached `127.0.0.1`; try `http://[::1]:{port}`.
7. Open `https://my-pc.tail1234.ts.net` on the phone. The browser can install it as an app (`app` FR-06).

Stop publishing with `tailscale serve --https=443 off` (or `tailscale serve reset`); `tailscale serve status` shows what is published.

## Do not

- Never use `tailscale funnel`: it publishes the app to the whole internet, and Selo Ops has no sign-in.
- Do not set `API_HOST` to `0.0.0.0` for this: the API stays on the loopback address, only the front is published, and it reaches the API through its proxy.

## When it does not work

- **"Blocked request. This host is not allowed"**: the front was started without the variable, or with another name. Set it, then restart the front.
- **403 "This host is not allowed" or "This origin is not allowed"** from the API: same cause, on the API's side. Restart the API with the variable.
- **502 on the phone, though the app runs**: `tailscale serve` keeps its target until you change it, and nothing listens there any more (typically `http://localhost:5173`, a dev run since stopped, while the desktop app serves the front on 3901). `tailscale serve status` shows the target; publish the running front again, `tailscale serve --bg http://localhost:3901` with the desktop app.
- **The page loads but does not refresh on code changes**: Vite's hot reload may not connect through `tailscale serve`; reload the page. Harmless.

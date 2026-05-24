# Rung 2 — Tailscale Setup

## What This Tests

Can your iPhone reach your Windows 11 machine by hostname from LTE (not on home WiFi)?

This is the networking layer of the project. Once this works, every service you run on your Windows machine is reachable from anywhere — including the Audioshelf app.

---

## What You'll Learn

- What a tailnet is (your private network of enrolled devices)
- What MagicDNS is (hostname resolution inside your tailnet)
- Why this is different from port forwarding (and better)
- What NAT traversal means in practice

---

## Step 1 — Install Tailscale on Windows 11

1. Go to https://tailscale.com/download and download the Windows installer
2. Run the installer
3. Sign in with Google, GitHub, or Microsoft account — this creates your tailnet
4. Tailscale will appear in the system tray (bottom right)
5. Your machine is now enrolled — note the MagicDNS hostname shown in the Tailscale admin console (it will look like `audio-host.<tailnet>.ts.net`)

---

## Step 2 — Install Tailscale on iPhone

1. Download Tailscale from the App Store
2. Sign in with the **same account** as your Windows machine
3. Both devices should now appear in your tailnet

**To verify:** Open the Tailscale app on iPhone. You should see your Windows machine listed as a device with a green dot.

---

## Step 3 — Enable MagicDNS

1. Go to https://login.tailscale.com/admin/dns
2. Enable MagicDNS (toggle near the top)
3. This gives every device in your tailnet a stable hostname

---

## Step 4 — Test Connectivity

On your iPhone, **turn off WiFi** (force LTE only). Then:

1. Open the Tailscale app — confirm it shows connected
2. Open Safari
3. Try to ping your Windows machine by hostname:
   - In Safari address bar, type: `http://audio-host.<tailnet>.ts.net:8080`
   - You won't get a response yet (nothing is running on port 8080) but you're testing DNS resolution

A better test: enable SSH on Windows and SSH from your phone, or run the Python test server from Rung 1 and try to load it.

**Quickest connectivity test:**

On Windows, run:

```
python -m http.server 8080
```

On iPhone (LTE, WiFi off), open Safari:

```
http://audio-host.<tailnet>.ts.net:8080
```

If you see a directory listing → Tailscale + MagicDNS is working. **Rung 2 passes.**

---

## Step 5 — Understanding What Just Happened

You accessed a server running on your home Windows machine from your phone on LTE, with no port forwarding, no router config, no static IP, no dynamic DNS service.

Tailscale established a direct encrypted tunnel between your phone and your machine using a technique called NAT traversal (specifically DERP relay + direct peer-to-peer when possible). MagicDNS resolved the hostname to the right IP inside your tailnet automatically.

This is the networking knowledge you earned here:

- **NAT:** your home router hides your machine behind a shared IP — normally makes it unreachable from outside
- **Tailscale's approach:** both devices connect outward to Tailscale's coordination server, which brokers a direct tunnel — no inbound port needed
- **MagicDNS:** a private DNS resolver that only works inside your tailnet — your hostname doesn't exist on the public internet

---

## Outcomes

**Directory listing loads on iPhone via LTE → PASS** Proceed to Rung 3.

**Can't reach the machine at all → FAIL** Check:

- Is Tailscale showing connected on both devices?
- Is MagicDNS enabled in the admin console?
- Is the Python server actually running on Windows?
- Is Windows Firewall blocking port 8080? (Temporarily disable to test)

Windows Firewall is the most common issue. If it's blocking:

1. Open Windows Defender Firewall → Advanced Settings
2. Add an inbound rule for TCP port 8080
3. Or temporarily disable the firewall to confirm that's the issue

---

## After This Test

Record results and proceed to `RUNG_3_SERVER.md`.

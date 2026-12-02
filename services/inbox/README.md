# Retake test inboxes

A Cloudflare Worker that keeps mail sent to `<name>.<workspace>@inbox.useretake.app`
for 24 hours, readable only with that workspace's key (`retake inbox` makes one).
Mail arrives from Forward Email (MX for `inbox.useretake.app`), which POSTs each
message to `/in`; only Forward Email's servers are accepted there.

Deploy (once, with a Cloudflare API token that can edit Workers and D1):

    npx wrangler d1 create retake-inbox          # put the id in wrangler.toml
    npx wrangler d1 execute retake-inbox --remote --file schema.sql
    npx wrangler deploy                          # also attaches inbox.useretake.app to the Worker

DNS for `inbox.useretake.app`: MX 10 `mx1.forwardemail.net`, MX 20 `mx2.forwardemail.net`,
TXT `forward-email=https://inbox.useretake.app/in`. The Worker answers at the same name
(Cloudflare adds that record itself), so one name is both the mail domain and the service.

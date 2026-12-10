import { channel } from "node:diagnostics_channel";

// Report only the port the fixture child actually bound. The services keep their usual listeners.
channel("tracing:net.server.listen:asyncEnd").subscribe(({ server }) => {
  const address = server.address();
  if (process.connected && address?.address === "127.0.0.1") {
    process.send({ fixturePort: address.port }, () => {});
  }
});

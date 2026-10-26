/** Affiche le `tools/list` publié (nom, titre, description, entrée) — aide à la rédaction des évals. */
import { connectedClient, testEngine } from "../src/testing/context.js";

const client = await connectedClient(await testEngine(), { capabilities: { elicitation: { form: {} } } });
const { tools } = await client.listTools();
for (const t of tools) {
  console.log(`\n## ${t.name} — ${t.title ?? ""}\n${t.description}\nannotations: ${JSON.stringify(t.annotations)}`);
  console.log(`input: ${JSON.stringify(t.inputSchema)}`);
}
const ins = client.getInstructions();
console.log(`\n## instructions du serveur\n${ins}`);
await client.close();

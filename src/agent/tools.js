import Ajv from 'ajv';
import { actionSchema } from './action-registry.js';
import { invalidDraft, strictObject } from './actions/schema.js';
import { getCatalogItems, readCatalogOrder, readPage, searchCatalog } from './catalog-tools.js';
import { prepareDraft } from './draft.js';

const proposeActions = {
  name: 'propose_actions',
  description: 'Submit the final ordered list of proposed changes. The validated draft is shown immediately for approval.',
  properties: { actions: actionSchema },
  async run({ catalog, setProposal, progress }, { actions }) {
    progress('Vérification des modifications…');
    const draft = await prepareDraft(catalog, actions);
    setProposal(draft);
    return { proposed: draft.actions.length, applied: false };
  }
};

const ajv = new Ajv({ strict: false });
const definitions = [searchCatalog, getCatalogItems, readCatalogOrder, readPage, proposeActions];
const functions = new Map(definitions.map(({ name, description, properties, run }) => {
  const parameters = strictObject(properties);
  return [name, { schema: { type: 'function', name, description, strict: true, parameters }, validate: ajv.compile(parameters), run }];
}));

export const openAITools = [
  ...[...functions.values()].map(({ schema }) => schema),
  { type: 'web_search', search_content_types: ['text', 'image'], image_settings: { max_results: 5, caption: true } }
];

export async function executeTool(call, context, redact) {
  const tool = functions.get(call.name);
  if (!tool) return { name: 'unknown', output: { error: 'Unknown tool.' } };
  try {
    const args = JSON.parse(call.arguments);
    if (JSON.stringify(args) !== JSON.stringify(args, (_key, value) => redact(value))) {
      throw invalidDraft('Sensitive information is not allowed in tool arguments.');
    }
    if (!tool.validate(args)) throw invalidDraft('Invalid tool arguments. Use the fields defined in the tool schema.');
    return { name: call.name, output: await tool.run(context, args) };
  } catch (error) {
    return { name: call.name, output: { error: error.status === 400 ? error.message : 'Tool request unavailable.' } };
  }
}

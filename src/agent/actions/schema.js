export function strictObject(properties) {
  return {
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties),
    properties
  };
}

export const text = maxLength => ({ type: 'string', maxLength });
export const nullable = schema => ({ anyOf: [schema, { type: 'null' }] });
export const id = { type: 'integer', minimum: 1 };
export const name = { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' };
export const categoryReference = { type: 'string', pattern: '^(?:[1-9][0-9]*|new:[a-z0-9-]{1,32})$' };

export function invalidDraft(message) {
  return Object.assign(new Error(message), { status: 400 });
}

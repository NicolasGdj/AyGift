import { DataTypes, Transaction } from 'sequelize';
import { openDatabase } from '../dao/db.js';

export const limits = Object.freeze({
  dailyPerCatalog: 100,
  dailyGlobal: 300,
  concurrent: 2,
  rounds: 10,
  webSearches: 12,
  webPerCall: 3,
  localTools: 24,
  outputTokens: 6000,
  inputBytes: 192 * 1024,
  timeoutMs: 150_000
});

export async function openAgentBudget(storage) {
  const db = openDatabase(storage);
  const Usage = db.define('AgentUsage', {
    scope: { type: DataTypes.STRING, primaryKey: true },
    day: { type: DataTypes.STRING, allowNull: false },
    turns: { type: DataTypes.INTEGER, allowNull: false }
  }, { timestamps: false });
  try {
    await Usage.sync();
  } catch (error) {
    await db.close();
    throw error;
  }

  return {
    close: () => db.close(),
    async reserve(catalog, now = new Date()) {
      const day = now.toISOString().slice(0, 10);
      return db.transaction({ type: Transaction.TYPES.IMMEDIATE }, async transaction => {
        const scopes = [['global', limits.dailyGlobal], ['catalog:' + catalog, limits.dailyPerCatalog]];
        const counters = [];
        for (const [scope, limit] of scopes) {
          const current = await Usage.findByPk(scope, { transaction });
          const turns = current?.day === day ? current.turns : 0;
          if (turns >= limit) return false;
          counters.push({ scope, day, turns: turns + 1 });
        }
        for (const counter of counters) await Usage.upsert(counter, { transaction });
        return true;
      });
    }
  };
}

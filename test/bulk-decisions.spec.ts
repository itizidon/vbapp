import {randomUUID} from 'node:crypto';
import {ForbiddenException} from '@nestjs/common';
import {bulkPendingDecisions} from '../src/common/bulk-decisions';
describe('bounded bulk decisions',()=>{
 it('deduplicates, isolates failures and never decides unavailable/stale IDs',async()=>{
  const [ok,foreign,stale,broken]=Array.from({length:4},()=>randomUUID());
  const lookup=jest.fn(async(id:string)=>({owned:id!==foreign,status:id===stale?'REJECTED':'PENDING'}));
  const decide=jest.fn(async(id:string)=>{if(id===broken)throw new ForbiddenException('secret details');return {status:'PUBLISHED'}});
  const results=await bulkPendingDecisions([ok,ok,foreign,stale,'bad',broken],'PUBLISHED',lookup,decide);
  expect(results).toHaveLength(5);expect(decide).toHaveBeenCalledTimes(2);
  expect(results.map(r=>r.outcome)).toEqual(['SUCCEEDED','FAILED','FAILED','FAILED','FAILED']);
  expect(JSON.stringify(results)).not.toContain('secret details');expect(results[1]).not.toHaveProperty('status');
 });
 it('confirms prior same-state decisions without invoking a mutation',async()=>{
  const decide=jest.fn();const rows=await bulkPendingDecisions([randomUUID()],'ACCEPTED',async()=>({owned:true,status:'ACCEPTED'}),decide);
  expect(rows[0].outcome).toBe('ALREADY_PROCESSED');expect(decide).not.toHaveBeenCalled();
 });
 it('rejects empty or oversized batches before work',async()=>{
  const lookup=jest.fn(),decide=jest.fn();
  await expect(bulkPendingDecisions([],'PUBLISHED',lookup,decide)).rejects.toThrow();
  await expect(bulkPendingDecisions(Array(101).fill(randomUUID()),'PUBLISHED',lookup,decide)).rejects.toThrow();
  expect(lookup).not.toHaveBeenCalled();
 });
});

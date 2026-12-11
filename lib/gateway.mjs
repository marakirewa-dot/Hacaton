// Charge budgets only for actual provider calls. No waiting queue holds open a chat.
export function createGateway(fetcher, {now=Date.now,limit=6,perMinute=60,perClient=20}={}) {
  const clients=new Map();
  let inflight=0, pauseUntil=0, errors=0;
  const pool={tokens:perMinute,at:now()};
  function refill(bucket,max,t) {
    bucket.tokens=Math.min(max,bucket.tokens+Math.max(0,t-bucket.at)*max/60000);
    bucket.at=t;
  }
  return address=>async (url,options)=>{
    const t=now();
    if (t<pauseUntil||inflight>=limit) throw Error('provider_busy');
    if (clients.size>1024) {
      for(const [key,bucket] of clients) if(t-bucket.at>60000)clients.delete(key);
      if(clients.size>1024&&!clients.has(address))throw Error('provider_busy');
    }
    const client=clients.get(address)||{tokens:perClient,at:t};
    refill(client,perClient,t);
    refill(pool,perMinute,t);
    if(client.tokens<1||pool.tokens<1)throw Error('provider_budget');
    client.tokens--;pool.tokens--;clients.set(address,client);
    inflight++;
    try {
      const result=await fetcher(url,options);
      if (result.status===429) pauseUntil=now()+15000;
      if (result.status>=500) throw Error('provider_error');
      errors=0;
      return result;
    } catch (e) {
      if (++errors>=3) {pauseUntil=now()+10000;errors=0;}
      throw e;
    } finally {inflight--;}
  };
}

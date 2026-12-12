import test from 'node:test';
import assert from 'node:assert/strict';
import {quote,begin,transition} from '../lib/settlement.mjs';

test('Этапы сходятся до копейки для разных ставок и сумм',()=>{
  for(const price of ['1','100,01','99 999 999.99'])for(const rate of [0,500,753,2000])for(let n=1;n<=5;n++){
    const q=quote(price,n,rate);
    let b=begin(q);
    const apply=(role,action)=>{b=transition(b,role,action,{reason:'Результат'}).balance};
    apply('client','reserve');
    for(let i=0;i<n;i++){
      apply('manager','submitWork');apply('client','acceptWork');
      assert.equal(b.held+b.commission+b.paid,b.total);
    }
    assert.equal(b.status,'paid');assert.equal(b.paid,q.net);assert.equal(b.commission,q.fee);
    assert.throws(()=>apply('client','acceptWork'));
  }
});
test('Цена и число этапов проверяются на сервере',()=>{
  for(const bad of ['0','-1','1e6','1.009','100000000','1 USD','1 2'])assert.throws(()=>quote(bad,1,500));
  for(const n of [0,6,2.1])assert.throws(()=>quote('100',n,500));
});

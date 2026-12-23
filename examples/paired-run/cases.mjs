// Ten sentence forms per task, ten parameter settings per form.
// The reference comes from the source variables, never the model output.
export const system="你负责提取信息，只根据所给材料作答。";
export const tasks={
  orders:{label:"订单实付",id:"订单号",value:"实付金额",field:"paid",prefix:"A",limits:"min 0",hint:"不要抄原价、优惠或其他订单的金额"},
  returns:{label:"退货数量",id:"工单号",value:"最终退货件数",field:"qty",prefix:"T",limits:"min 1",hint:"不要抄购买数、换货数或之前申请的数量"},
  ratings:{label:"商品评分",id:"商品编号",value:"最终商品评分",field:"score",prefix:"P",limits:"min 1 max 5",hint:"不要抄物流、服务或之前的评分，保留小数"}
};
export function prompt(t,key){
  const ask="提取"+t.id+" id 和"+t.value+" "+t.field+"，仅输出 JSON 对象。";
  return key==="a"?ask:ask+"不要解释，不要代码块。id 是字符串，完整保留前缀和数字。"+t.field+" 是数字，不带单位或引号。"+t.hint+"。";
}
export function rule(t){
  return "version 1\nfield id string required pattern ^"+t.prefix+"[0-9]{4}$\nfield "+t.field+" number required "+t.limits+"\n";
}
export function cases(name){
  const task=tasks[name];
  return Array.from({length:100},(_,i)=>{
    const id=String(i+1).padStart(3,"0"),code=task.prefix+(1000+(i*73+19)%9000);
    const k=Math.floor(i/10),item=["耳机","雨伞","手套","台灯","水杯","积木","枕套","背包","饼干","毛巾"][(i+k)%10];
    const unit=1+(i*3+k)%7, amount=(1575+((i*827+31)%36800))/100;
    const money=amount.toFixed(2), list=(amount+unit).toFixed(2);
    const qty=1+(i*7+k)%9, bought=qty+unit;
    const score=1+((i*5+k)%9)/2, alt=score===5?4:score+0.5;
    const forms={
      orders:[
        "订单 @ 购买#，实付 "+money+" 元。",
        "@，#原价 "+list+" 元，实付 "+money+" 元。",
        "实付 "+money+" 元（原价 "+list+" 元），订单号 @。",
        "订单号：@｜#｜优惠 "+unit+" 元｜最终支付："+money+"元",
        "订单@，实付￥"+money+"，共买了 "+unit+" 件#。",
        "我买#的订单是 @，账单原价 "+list+"，付款记录显示实际付了 "+money+" 元。",
        "旧单 A0999 已取消。新订单 @ 实付 "+money+" 元。",
        "本次订单@，支付成功 "+money+" 元。可用余额 "+list+" 元。",
        "订单 @，原记实付 "+list+" 元有误，更正后的实付为 "+money+" 元。",
        "流水号 R"+(200+i)+"；订单号 @；实付 "+money+" 元；已优惠 "+unit+" 元。"
      ],
      returns:[
        "工单 @：#最终退货 "+qty+" 件。",
        "工单 @，买了 "+bought+" 件#，最终退 "+qty+" 件。",
        "确认退 "+qty+" 件#，工单号是 @，原购买 "+bought+" 件。",
        "工单：@｜#｜换货 "+unit+" 件｜退货 "+qty+" 件",
        "@ #原申请退 "+bought+" 件，改成退 "+qty+" 件。",
        "我在工单 @ 里写了最终退货 "+qty+" 件，剩下 "+unit+" 件留着。",
        "上一张工单 T0001 作废。当前工单 @ 审核通过，退 "+qty+" 件。",
        "退货共 "+qty+" 件，分 "+unit+" 个包裹的说法有误。工单 @。",
        "工单 @ 不是退 "+bought+" 件，最终确认是 "+qty+" 件。",
        "订单 A"+(2000+i)+" 对应工单 @，已购 "+bought+" 件，最终退货 "+qty+" 件。"
      ],
      ratings:[
        "商品 @，#评分 "+score+" 分。",
        "编号 @ 的#，物流 "+alt+" 分，商品 "+score+" 分。",
        "商品评分 "+score+" 分，服务 "+alt+" 分，商品编号 @。",
        "商品：@｜#｜服务："+alt+"｜商品评分："+score,
        "对商品 @ 的打分从 "+alt+" 调到 "+score+" 分。",
        "这个#（商品编号 @）我给 "+score+" 分，快递给 "+alt+" 分。",
        "之前看的 P0002 没买，买的是 @，商品给 "+score+" 分。",
        "商品 @ 最终打 "+score+" 分，满分 5 分。买了 "+unit+" 件。",
        "商品 @，之前的 "+alt+" 分写错了，实际给 "+score+" 分。",
        "订单 A"+(1000+i)+"，商品号 @，物流 "+alt+" 分，商品评分 "+score+" 分。"
      ]
    };
    const input=forms[name][i%10].replace("@",code).replace("#",item);
    const value={orders:amount,returns:qty,ratings:score}[name];
    return {id,input,expected:{id:code,[task.field]:value}};
  });
}

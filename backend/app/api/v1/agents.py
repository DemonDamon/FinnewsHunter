"""
智能体 API 路由 - Phase 2
提供辩论功能、执行日志、性能监控等接口
"""
import logging
import json
import re
import asyncio
import threading
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Dict, Any, AsyncGenerator
from fastapi import APIRouter, Depends, HTTPException, Query, Body
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, desc, or_

from ...core.database import get_db
from ...core.runtime_settings import get_agent_override
from ...models.news import News
from ...models.analysis import Analysis
from ...agents import (
    create_debate_workflow,
    create_orchestrator,
    create_data_collector
)
from ...services.llm_service import get_llm_provider
from ...services.stock_data_service import stock_data_service

logger = logging.getLogger(__name__)

router = APIRouter()


# ============ 多语言提示词辅助函数 ============

def get_prompts(language: str = "zh") -> Dict[str, str]:
    """获取多语言提示词"""
    if language == "en":
        return {
            "quick_analyst_system": "You are a professional stock analyst, skilled in quick analysis and decision-making.",
            "quick_analysis_prompt": """Please provide a quick investment analysis for {stock_name}({stock_code}).

Background:
{context}

Related News:
{news}

Please quickly provide:
1. Core Viewpoint (one sentence)
2. Bullish Factors (3 points)
3. Bearish Factors (3 points)
4. Investment Recommendation (Buy/Hold/Sell)
5. Risk Warning""",
            "data_collector_content": "📊 Collected relevant data for {stock_name}: {count} news items, financial data ready.\n\nDebate will begin in {rounds} rounds.",
            "bull_system": "You are a bullish researcher, skilled at analyzing stocks from a positive perspective. When answering user questions, maintain an optimistic but rational attitude.",
            "bear_system": "You are a bearish researcher, skilled at identifying risks. When answering user questions, remain cautious and focus on potential risks.",
            "manager_system": "You are an experienced investment manager, skilled at comprehensive analysis and providing investment advice. Answer user questions objectively and professionally.",
            "phase_start": "Starting {mode} mode analysis",
            "phase_analyzing": "Quick analyst is analyzing...",
            "phase_data_collection": "Data Collector is gathering materials...",
            "role_quick_analyst": "Quick Analyst",
            "role_data_collector": "Data Collector",
            "round_debate": "Round {round}/{max_rounds} debate",
            "role_bull": "Bull Researcher",
            "role_bear": "Bear Researcher",
            "bull_first_round": """You are a bullish researcher participating in a bull vs bear debate about {stock_name}({stock_code}).

Background: {context}
News: {news}

This is Round 1. Please make an opening statement (about 150 words):
1. State your core bullish view
2. Provide 2-3 key arguments""",
            "bull_subsequent_rounds": """You are a bullish researcher debating with a bearish researcher about {stock_name}.

This is Round {round}.

The bearish researcher just said:
"{bear_last_statement}"

Please refute the opponent's arguments and add new points (about 120 words):
1. Point out flaws in the opponent's arguments
2. Add new bullish reasons""",
            "bear_first_round": """You are a bearish researcher participating in a bull vs bear debate about {stock_name}({stock_code}).

Background: {context}
News: {news}

This is Round 1. Please make an opening statement (about 150 words):
1. State your core bearish view
2. Provide 2-3 key risk points""",
            "bear_subsequent_rounds": """You are a bearish researcher debating with a bullish researcher about {stock_name}.

This is Round {round}.

The bullish researcher just said:
"{bull_last_statement}"

Please refute the opponent's arguments and add new points (about 120 words):
1. Point out flaws in the opponent's arguments
2. Add new risk points""",
            "manager_decision": """You are an investment manager synthesizing the debate between bullish and bearish researchers to make a final investment decision.

Stock: {stock_name}({stock_code})

Bullish Researcher's View:
{bull_analysis}

Bearish Researcher's View:
{bear_analysis}

Please provide the final decision (about 200 words):
1. Comprehensive evaluation of both views
2. Investment recommendation (Strongly Recommend/Recommend/Neutral/Avoid/Caution)
3. Reasoning and risk warnings""",
        }
    else:  # zh (default)
        return {
            "quick_analyst_system": "你是一位专业的股票分析师，擅长快速分析和决策。",
            "quick_analysis_prompt": """请对 {stock_name}({stock_code}) 进行快速投资分析。

背景资料:
{context}

相关新闻:
{news}

请快速给出：
1. 核心观点（一句话）
2. 看多因素（3点）
3. 看空因素（3点）
4. 投资建议（买入/持有/卖出）
5. 风险提示""",
            "data_collector_content": "📊 已搜集 {stock_name} 的相关数据：{count} 条新闻，财务数据已就绪。\n\n辩论即将开始，共 {rounds} 轮。",
            "bull_system": get_agent_override("BullResearcher").get("system_prompt")
            or "你是一位看多研究员，擅长从积极角度分析股票。回答用户问题时保持乐观但理性的态度。",
            "bear_system": get_agent_override("BearResearcher").get("system_prompt")
            or "你是一位看空研究员，擅长发现风险。回答用户问题时保持谨慎，重点指出潜在风险。",
            "manager_system": get_agent_override("InvestmentManager").get("system_prompt")
            or "你是一位经验丰富的投资经理，擅长综合分析和给出投资建议。回答用户问题时客观、专业。",
            "phase_start": "开始{mode}模式分析",
            "phase_analyzing": "快速分析师正在分析...",
            "phase_data_collection": "数据专员正在搜集资料...",
            "role_quick_analyst": "快速分析师",
            "role_data_collector": "数据专员",
            "round_debate": "第 {round}/{max_rounds} 轮辩论",
            "role_bull": "看多研究员",
            "role_bear": "看空研究员",
            "bull_first_round": """你是看多研究员，正在参与关于 {stock_name}({stock_code}) 的多空辩论。

背景资料: {context}
新闻: {news}

这是第1轮辩论，请做开场陈述（约150字）：
1. 表明你的核心看多观点
2. 给出2-3个关键论据""",
            "bull_subsequent_rounds": """你是看多研究员，正在与看空研究员辩论 {stock_name}。

这是第{round}轮辩论。

对方（看空研究员）刚才说：
"{bear_last_statement}"

请反驳对方观点并补充新论据（约120字）：
1. 指出对方论据的漏洞
2. 补充新的看多理由""",
            "bear_first_round": """你是看空研究员，正在参与关于 {stock_name}({stock_code}) 的多空辩论。

背景资料: {context}
新闻: {news}

这是第1轮辩论，请做开场陈述（约150字）：
1. 表明你的核心看空观点
2. 给出2-3个关键风险点""",
            "bear_subsequent_rounds": """你是看空研究员，正在与看多研究员辩论 {stock_name}。

这是第{round}轮辩论。

对方（看多研究员）刚才说：
"{bull_last_statement}"

请反驳对方观点并补充新论据（约120字）：
1. 指出对方论据的漏洞
2. 补充新的风险点""",
            "manager_decision": """你是投资经理，正在综合看多和看空研究员的辩论，做出最终投资决策。

股票: {stock_name}({stock_code})

看多研究员观点:
{bull_analysis}

看空研究员观点:
{bear_analysis}

请给出最终决策（约200字）：
1. 综合评估双方观点
2. 给出投资建议（强烈推荐/推荐/中性/回避/谨慎）
3. 说明理由和风险提示""",
        }


# ============ 模拟数据存储（生产环境应使用数据库） ============

# 存储执行日志
execution_logs: List[Dict[str, Any]] = []

# 存储辩论结果
debate_results: Dict[str, Dict[str, Any]] = {}


# ============ Pydantic 模型 ============

class DebateRequest(BaseModel):
    """辩论请求"""
    stock_code: str = Field(..., description="股票代码")
    stock_name: Optional[str] = Field(None, description="股票名称")
    context: Optional[str] = Field(None, description="额外背景信息")
    provider: Optional[str] = Field(None, description="LLM提供商")
    model: Optional[str] = Field(None, description="模型名称")
    mode: Optional[str] = Field("parallel", description="辩论模式: parallel, realtime_debate, quick_analysis")
    language: Optional[str] = Field("zh", description="语言设置: zh=中文, en=英文")


class DebateResponse(BaseModel):
    """辩论响应"""
    success: bool
    debate_id: Optional[str] = None
    stock_code: str
    stock_name: Optional[str] = None
    mode: Optional[str] = None  # 辩论模式
    bull_analysis: Optional[Dict[str, Any]] = None
    bear_analysis: Optional[Dict[str, Any]] = None
    final_decision: Optional[Dict[str, Any]] = None
    quick_analysis: Optional[Dict[str, Any]] = None  # 快速分析结果
    debate_history: Optional[List[Dict[str, Any]]] = None  # 实时辩论历史
    trajectory: Optional[List[Dict[str, Any]]] = None
    execution_time: Optional[float] = None
    error: Optional[str] = None


class AgentLogEntry(BaseModel):
    """智能体日志条目"""
    id: str
    timestamp: str
    agent_name: str
    agent_role: Optional[str] = None
    action: str
    status: str  # "started", "completed", "failed"
    details: Optional[Dict[str, Any]] = None
    execution_time: Optional[float] = None


class AgentMetrics(BaseModel):
    """智能体性能指标"""
    total_executions: int
    successful_executions: int
    failed_executions: int
    avg_execution_time: float
    agent_stats: Dict[str, Dict[str, Any]]
    recent_activity: List[Dict[str, Any]]


class TrajectoryStep(BaseModel):
    """执行轨迹步骤"""
    step_id: str
    step_name: str
    timestamp: str
    agent_name: Optional[str] = None
    input_data: Optional[Dict[str, Any]] = None
    output_data: Optional[Dict[str, Any]] = None
    duration: Optional[float] = None
    status: str


class SearchPlanRequest(BaseModel):
    """生成搜索计划请求"""
    query: str
    stock_code: str
    stock_name: Optional[str] = None


class SearchExecuteRequest(BaseModel):
    """执行搜索计划请求"""
    plan: Dict[str, Any]  # 完整的 SearchPlan 对象


# ============ API 端点 ============

@router.post("/debate", response_model=DebateResponse)
async def run_stock_debate(
    request: DebateRequest,
    db: AsyncSession = Depends(get_db)
):
    """
    触发股票辩论分析（Bull vs Bear）
    
    - **stock_code**: 股票代码
    - **stock_name**: 股票名称（可选）
    - **context**: 额外背景信息（可选）
    - **provider**: LLM提供商（可选）
    - **model**: 模型名称（可选）
    """
    logger.info(f"🎯 收到辩论请求: stock_code={request.stock_code}, stock_name={request.stock_name}")
    
    start_time = datetime.utcnow()
    debate_id = f"debate_{start_time.strftime('%Y%m%d%H%M%S')}_{request.stock_code}"
    
    try:
        # 记录开始
        log_entry = {
            "id": debate_id,
            "timestamp": start_time.isoformat(),
            "agent_name": "DebateWorkflow",
            "action": "debate_start",
            "status": "started",
            "details": {
                "stock_code": request.stock_code,
                "stock_name": request.stock_name
            }
        }
        execution_logs.append(log_entry)
        
        # 标准化股票代码
        code = request.stock_code.upper()
        if code.startswith("SH") or code.startswith("SZ"):
            short_code = code[2:]
        else:
            short_code = code
            code = f"SH{code}" if code.startswith("6") else f"SZ{code}"
        
        logger.info(f"🔍 查询股票 {code} 的关联新闻...")
        
        # 获取关联新闻 - 使用 PostgreSQL 原生 ARRAY 查询语法
        from sqlalchemy import text
        stock_codes_filter = text(
            "(stock_codes @> ARRAY[:code1]::varchar[] OR stock_codes @> ARRAY[:code2]::varchar[])"
        ).bindparams(code1=short_code, code2=code)
        
        news_query = select(News).where(stock_codes_filter).order_by(desc(News.publish_time)).limit(10)
        
        result = await db.execute(news_query)
        news_list = result.scalars().all()
        
        logger.info(f"📰 找到 {len(news_list)} 条关联新闻")
        
        news_data = [
            {
                "id": n.id,
                "title": n.title,
                "content": n.content[:500],
                "sentiment_score": n.sentiment_score,
                "publish_time": n.publish_time.isoformat() if n.publish_time else None
            }
            for n in news_list
        ]
        
        # 如果没有关联新闻，给出警告
        if not news_data:
            logger.warning(f"⚠️ 股票 {code} 没有关联新闻，辩论将基于空数据进行")
        
        # 获取财务数据和资金流向（用于增强辩论上下文）
        logger.info(f"📊 获取 {code} 的财务数据和资金流向...")
        try:
            debate_context = await stock_data_service.get_debate_context(code)
            akshare_context = debate_context.get("summary", "")
            logger.info(f"📊 获取到额外数据: {akshare_context[:100]}...")
        except Exception as e:
            logger.warning(f"⚠️ 获取财务数据失败: {e}")
            akshare_context = ""
        
        # 合并用户提供的上下文和 akshare 数据
        full_context = ""
        if request.context:
            full_context += f"【用户补充信息】\n{request.context}\n\n"
        if akshare_context:
            full_context += f"【实时数据】\n{akshare_context}"
        
        # 创建 LLM provider（如果指定了自定义配置）
        llm_provider = None
        if request.provider or request.model:
            logger.info(f"🤖 使用自定义模型: provider={request.provider}, model={request.model}")
            llm_provider = get_llm_provider(
                provider=request.provider,
                model=request.model
            )
        else:
            logger.info("🤖 使用默认 LLM 配置")
        
        # 选择辩论模式
        mode = request.mode or "parallel"
        logger.info(f"⚔️ 开始辩论工作流，模式: {mode}")
        
        if mode == "parallel":
            # 使用原有的并行工作流
            workflow = create_debate_workflow(llm_provider)
            debate_result = await workflow.run_debate(
                stock_code=code,
                stock_name=request.stock_name or code,
                news_list=news_data,
                context=full_context
            )
        else:
            # 使用新的编排器（支持 realtime_debate 和 quick_analysis）
            orchestrator = create_orchestrator(mode=mode, llm_provider=llm_provider)
            debate_result = await orchestrator.run(
                stock_code=code,
                stock_name=request.stock_name or code,
                context=full_context,
                news_list=news_data
            )
        
        end_time = datetime.utcnow()
        execution_time = (end_time - start_time).total_seconds()
        
        # 存储结果
        debate_results[debate_id] = debate_result
        
        # 记录完成
        log_entry = {
            "id": f"{debate_id}_complete",
            "timestamp": end_time.isoformat(),
            "agent_name": "DebateWorkflow",
            "action": "debate_complete",
            "status": "completed" if debate_result.get("success") else "failed",
            "details": {
                "stock_code": request.stock_code,
                "rating": debate_result.get("final_decision", {}).get("rating", "unknown")
            },
            "execution_time": execution_time
        }
        execution_logs.append(log_entry)
        
        if debate_result.get("success"):
            return DebateResponse(
                success=True,
                debate_id=debate_id,
                stock_code=code,
                stock_name=request.stock_name,
                mode=mode,
                bull_analysis=debate_result.get("bull_analysis"),
                bear_analysis=debate_result.get("bear_analysis"),
                final_decision=debate_result.get("final_decision"),
                quick_analysis=debate_result.get("quick_analysis"),
                debate_history=debate_result.get("debate_history"),
                trajectory=debate_result.get("trajectory"),
                execution_time=execution_time
            )
        else:
            return DebateResponse(
                success=False,
                debate_id=debate_id,
                stock_code=code,
                mode=mode,
                error=debate_result.get("error", "Unknown error")
            )
    
    except Exception as e:
        logger.error(f"Debate failed: {e}", exc_info=True)
        
        # 记录失败
        log_entry = {
            "id": f"{debate_id}_error",
            "timestamp": datetime.utcnow().isoformat(),
            "agent_name": "DebateWorkflow",
            "action": "debate_error",
            "status": "failed",
            "details": {"error": str(e)}
        }
        execution_logs.append(log_entry)
        
        return DebateResponse(
            success=False,
            debate_id=debate_id,
            stock_code=request.stock_code,
            error=str(e)
        )


# ============ SSE 流式辩论 ============

async def generate_debate_stream(
    stock_code: str,
    stock_name: str,
    mode: str,
    context: str,
    news_data: List[Dict],
    llm_provider,
    language: str = "zh"
) -> AsyncGenerator[str, None]:
    """
    生成辩论的 SSE 流
    
    事件类型:
    - phase: 阶段变化
    - agent: 智能体发言
    - progress: 进度更新
    - result: 最终结果
    - error: 错误信息
    """
    debate_id = f"debate_{datetime.utcnow().strftime('%Y%m%d%H%M%S')}"
    prompts = get_prompts(language)
    
    def sse_event(event_type: str, data: Dict) -> str:
        """格式化 SSE 事件"""
        return f"event: {event_type}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"
    
    try:
        # 发送开始事件
        yield sse_event("phase", {
            "phase": "start",
            "message": prompts["phase_start"].format(mode=mode),
            "debate_id": debate_id
        })
        
        if mode == "quick_analysis":
            # 快速分析模式 - 使用流式输出
            yield sse_event("phase", {"phase": "analyzing", "message": prompts["phase_analyzing"]})
            
            news_titles = json.dumps([n.get('title', '') for n in news_data[:5]], ensure_ascii=False)
            prompt = prompts["quick_analysis_prompt"].format(
                stock_name=stock_name,
                stock_code=stock_code,
                context=context[:2000],
                news=news_titles
            )
            
            messages = [
                {"role": "system", "content": prompts["quick_analyst_system"]},
                {"role": "user", "content": prompt}
            ]
            
            full_response = ""
            for chunk in llm_provider.stream(messages):
                full_response += chunk
                yield sse_event("agent", {
                    "agent": "QuickAnalyst",
                    "role": prompts["role_quick_analyst"],
                    "content": chunk,
                    "is_chunk": True
                })
                await asyncio.sleep(0)  # 让出控制权
            
            # 发送完成事件
            yield sse_event("result", {
                "success": True,
                "mode": mode,
                "quick_analysis": {
                    "analysis": full_response,
                    "success": True
                },
                "execution_time": 0
            })
            
        elif mode == "realtime_debate":
            # 实时辩论模式 - 多轮交锋
            max_rounds = 3  # 最大辩论轮数
            
            yield sse_event("phase", {"phase": "data_collection", "message": prompts["phase_data_collection"]})
            await asyncio.sleep(0.3)
            
            # 数据搜集
            yield sse_event("agent", {
                "agent": "DataCollector",
                "role": prompts["role_data_collector"],
                "content": prompts["data_collector_content"].format(
                    stock_name=stock_name,
                    count=len(news_data),
                    rounds=max_rounds
                ),
                "is_chunk": False
            })
            
            # 辩论历史（用于上下文）
            debate_history = []
            bull_full = ""
            bear_full = ""
            
            # 多轮辩论
            for round_num in range(1, max_rounds + 1):
                yield sse_event("phase", {
                    "phase": "debate",
                    "message": prompts["round_debate"].format(round=round_num, max_rounds=max_rounds),
                    "round": round_num,
                    "max_rounds": max_rounds
                })
                
                # === Bull 发言 ===
                yield sse_event("agent", {
                    "agent": "BullResearcher",
                    "role": prompts["role_bull"],
                    "content": "",
                    "is_start": True,
                    "round": round_num
                })
                
                if round_num == 1:
                    # 第一轮：开场陈述
                    news_titles = json.dumps([n.get('title', '') for n in news_data[:3]], ensure_ascii=False)
                    bull_prompt = prompts["bull_first_round"].format(
                        stock_name=stock_name,
                        stock_code=stock_code,
                        context=context[:800],
                        news=news_titles
                    )
                else:
                    # 后续轮次：反驳对方
                    last_bear = debate_history[-1]["content"] if debate_history else ""
                    bull_prompt = prompts["bull_subsequent_rounds"].format(
                        stock_name=stock_name,
                        round=round_num,
                        bear_last_statement=last_bear[:300]
                    )
                
                bull_system_msg = prompts["bull_system"] if language == "en" else "你是一位辩论中的看多研究员。言简意赅，有理有据，语气自信但不傲慢。"
                bull_messages = [
                    {"role": "system", "content": bull_system_msg},
                    {"role": "user", "content": bull_prompt}
                ]
                
                bull_response = ""
                for chunk in llm_provider.stream(bull_messages):
                    bull_response += chunk
                    yield sse_event("agent", {
                        "agent": "BullResearcher",
                        "role": "看多研究员",
                        "content": chunk,
                        "is_chunk": True,
                        "round": round_num
                    })
                    await asyncio.sleep(0)
                
                round_marker = f"\n\n**【Round {round_num}】**\n" if language == "en" else f"\n\n**【第{round_num}轮】**\n"
                bull_full += round_marker + bull_response
                debate_history.append({"agent": "Bull", "round": round_num, "content": bull_response})
                
                yield sse_event("agent", {
                    "agent": "BullResearcher",
                    "role": prompts["role_bull"],
                    "content": "",
                    "is_end": True,
                    "round": round_num
                })
                
                # === Bear 发言（反驳） ===
                yield sse_event("agent", {
                    "agent": "BearResearcher",
                    "role": prompts["role_bear"],
                    "content": "",
                    "is_start": True,
                    "round": round_num
                })
                
                if round_num == 1:
                    news_titles = json.dumps([n.get('title', '') for n in news_data[:3]], ensure_ascii=False)
                    bear_prompt = prompts["bear_first_round"].format(
                        stock_name=stock_name,
                        stock_code=stock_code,
                        context=context[:800],
                        news=news_titles
                    )
                else:
                    bear_prompt = prompts["bear_subsequent_rounds"].format(
                        stock_name=stock_name,
                        round=round_num,
                        bull_last_statement=bull_response[:300]
                    )
                
                bear_system_msg = prompts["bear_system"] if language == "en" else "你是一位辩论中的看空研究员。言简意赅，善于发现风险，语气谨慎但有说服力。"
                bear_messages = [
                    {"role": "system", "content": bear_system_msg},
                    {"role": "user", "content": bear_prompt}
                ]
                
                bear_response = ""
                for chunk in llm_provider.stream(bear_messages):
                    bear_response += chunk
                    yield sse_event("agent", {
                        "agent": "BearResearcher",
                        "role": prompts["role_bear"],
                        "content": chunk,
                        "is_chunk": True,
                        "round": round_num
                    })
                    await asyncio.sleep(0)
                
                bear_full += round_marker + bear_response
                debate_history.append({"agent": "Bear", "round": round_num, "content": bear_response})
                
                yield sse_event("agent", {
                    "agent": "BearResearcher",
                    "role": prompts["role_bear"],
                    "content": "",
                    "is_end": True,
                    "round": round_num
                })
            
            # === 投资经理总结决策 ===
            decision_msg = "Debate ended, Investment Manager is making final decision..." if language == "en" else "辩论结束，投资经理正在做最终决策..."
            yield sse_event("phase", {"phase": "decision", "message": decision_msg})
            
            manager_role = "Investment Manager" if language == "en" else "投资经理"
            yield sse_event("agent", {
                "agent": "InvestmentManager",
                "role": manager_role,
                "content": "",
                "is_start": True
            })
            
            # 整理辩论历史
            debate_summary = "\n".join([
                f"【第{h['round']}轮-{'看多' if h['agent']=='Bull' else '看空'}】{h['content'][:150]}..."
                for h in debate_history
            ])
            
            decision_prompt = prompts["manager_decision"].format(
                stock_name=stock_name,
                stock_code=stock_code,
                bull_analysis=bull_full[:1000],
                bear_analysis=bear_full[:1000]
            )
            
            manager_system_msg = prompts["manager_system"] if language == "en" else "你是一位经验丰富的投资经理，善于在多空观点中做出理性决策。"
            decision_messages = [
                {"role": "system", "content": manager_system_msg},
                {"role": "user", "content": decision_prompt}
            ]
            
            decision = ""
            for chunk in llm_provider.stream(decision_messages):
                decision += chunk
                yield sse_event("agent", {
                    "agent": "InvestmentManager",
                    "role": manager_role,
                    "content": chunk,
                    "is_chunk": True
                })
                await asyncio.sleep(0)
            
            yield sse_event("agent", {
                "agent": "InvestmentManager",
                "role": manager_role,
                "content": "",
                "is_end": True
            })
            
            # 提取评级
            if language == "en":
                rating = "Neutral"
                for r in ["Strongly Recommend", "Recommend", "Neutral", "Caution", "Avoid"]:
                    if r in decision:
                        rating = r
                        break
            else:
                rating = "中性"
                for r in ["强烈推荐", "推荐", "中性", "谨慎", "回避"]:
                    if r in decision:
                        rating = r
                        break
            
            # 发送完成事件
            yield sse_event("result", {
                "success": True,
                "mode": mode,
                "debate_id": debate_id,
                "total_rounds": max_rounds,
                "bull_analysis": {"analysis": bull_full.strip(), "success": True, "agent_name": "BullResearcher", "agent_role": prompts["role_bull"]},
                "bear_analysis": {"analysis": bear_full.strip(), "success": True, "agent_name": "BearResearcher", "agent_role": prompts["role_bear"]},
                "final_decision": {"decision": decision, "rating": rating, "success": True, "agent_name": "InvestmentManager", "agent_role": manager_role},
                "debate_history": debate_history
            })
            
        else:
            # parallel 模式：看多/看空双线程同时流式，经队列交替推送到前端；
            # 两路完成后投资经理再汇总决策。同步 stream() 跑在各自线程里，
            # chunk 通过 call_soon_threadsafe 回投 asyncio 队列。
            yield sse_event("phase", {"phase": "parallel_analysis", "message": "Bull/Bear 并行分析中..."})

            format_hint = """输出格式要求（Markdown）：
- 用 ## 分节标题组织（如 ## 核心观点、## 基本面分析、## 估值分析、## 风险提示）
- 每节先一句话点题，再用简短段落或要点列表展开，避免大段平铺文字
- 比较数据时使用标准 Markdown 表格（| 列 | 列 | 且含 |---|---| 分隔行），不要用空格对齐文本冒充表格
- 关键结论用 **加粗** 标注，全文约 600 字以内"""

            bull_prompt = f"""你是看多研究员，请从积极角度分析 {stock_name}({stock_code})：
背景资料: {context[:1500]}
新闻: {json.dumps([n.get('title', '') for n in news_data[:5]], ensure_ascii=False)}
请给出完整的看多分析报告。
{format_hint}"""

            bear_prompt = f"""你是看空研究员，请从风险角度分析 {stock_name}({stock_code})：
背景资料: {context[:1500]}
新闻: {json.dumps([n.get('title', '') for n in news_data[:5]], ensure_ascii=False)}
请给出完整的看空分析报告。
{format_hint}"""

            loop = asyncio.get_running_loop()
            queue: asyncio.Queue = asyncio.Queue()
            results: Dict[str, str] = {}

            def _produce(agent_name: str, role: str, messages: List[Dict[str, str]], key: str) -> None:
                text = ""

                def emit(item) -> None:
                    loop.call_soon_threadsafe(queue.put_nowait, item)

                try:
                    emit(sse_event("agent", {"agent": agent_name, "role": role, "content": "", "is_start": True}))
                    for chunk in llm_provider.stream(messages):
                        text += chunk
                        emit(sse_event("agent", {"agent": agent_name, "role": role, "content": chunk, "is_chunk": True}))
                except Exception as exc:
                    logger.error(f"Parallel debate stream error ({agent_name}): {exc}", exc_info=True)
                    emit(sse_event("error", {"message": str(exc), "agent": agent_name}))
                finally:
                    results[key] = text
                    emit(sse_event("agent", {"agent": agent_name, "role": role, "content": "", "is_end": True}))
                    emit(None)

            bull_thread = threading.Thread(
                target=_produce,
                args=(
                    "BullResearcher",
                    "看多研究员",
                    [
                        {"role": "system", "content": "你是一位乐观但理性的股票研究员。"},
                        {"role": "user", "content": bull_prompt},
                    ],
                    "bull",
                ),
                daemon=True,
            )
            bear_thread = threading.Thread(
                target=_produce,
                args=(
                    "BearResearcher",
                    "看空研究员",
                    [
                        {"role": "system", "content": "你是一位谨慎的股票研究员。"},
                        {"role": "user", "content": bear_prompt},
                    ],
                    "bear",
                ),
                daemon=True,
            )
            bull_thread.start()
            bear_thread.start()

            finished = 0
            while finished < 2:
                item = await queue.get()
                if item is None:
                    finished += 1
                    continue
                yield item

            await asyncio.to_thread(bull_thread.join)
            await asyncio.to_thread(bear_thread.join)
            bull_analysis = results.get("bull", "")
            bear_analysis = results.get("bear", "")
            
            # 投资经理决策
            yield sse_event("phase", {"phase": "decision", "message": "投资经理决策中..."})
            yield sse_event("agent", {"agent": "InvestmentManager", "role": "投资经理", "content": "", "is_start": True})
            
            decision_prompt = f"""综合以下多空观点，对 {stock_name} 做出投资决策：
【看多】{bull_analysis[:800]}
【看空】{bear_analysis[:800]}
请给出评级[强烈推荐/推荐/中性/谨慎/回避]和决策理由。"""
            
            decision = ""
            for chunk in llm_provider.stream([
                {"role": "system", "content": "你是投资经理。"},
                {"role": "user", "content": decision_prompt}
            ]):
                decision += chunk
                yield sse_event("agent", {"agent": "InvestmentManager", "role": "投资经理", "content": chunk, "is_chunk": True})
                await asyncio.sleep(0)
            yield sse_event("agent", {"agent": "InvestmentManager", "role": "投资经理", "content": "", "is_end": True})
            
            rating = "中性"
            for r in ["强烈推荐", "推荐", "中性", "谨慎", "回避"]:
                if r in decision:
                    rating = r
                    break
            
            yield sse_event("result", {
                "success": True,
                "mode": mode,
                "bull_analysis": {"analysis": bull_analysis, "success": True, "agent_name": "BullResearcher", "agent_role": "看多研究员"},
                "bear_analysis": {"analysis": bear_analysis, "success": True, "agent_name": "BearResearcher", "agent_role": "看空研究员"},
                "final_decision": {"decision": decision, "rating": rating, "success": True, "agent_name": "InvestmentManager", "agent_role": "投资经理"}
            })
        
        yield sse_event("phase", {"phase": "complete", "message": "分析完成"})
        
    except Exception as e:
        logger.error(f"SSE Debate error: {e}", exc_info=True)
        yield sse_event("error", {"message": str(e)})


@router.post("/debate/stream")
async def run_stock_debate_stream(
    request: DebateRequest,
    db: AsyncSession = Depends(get_db)
):
    """
    流式辩论分析（SSE）
    
    使用 Server-Sent Events 实时推送辩论过程
    """
    logger.info(f"🎯 收到流式辩论请求: stock_code={request.stock_code}, mode={request.mode}")
    
    # 标准化股票代码
    code = request.stock_code.upper()
    if code.startswith("SH") or code.startswith("SZ"):
        short_code = code[2:]
    else:
        short_code = code
        code = f"SH{code}" if code.startswith("6") else f"SZ{code}"
    
    # 获取关联新闻
    from sqlalchemy import text
    stock_codes_filter = text(
        "(stock_codes @> ARRAY[:code1]::varchar[] OR stock_codes @> ARRAY[:code2]::varchar[])"
    ).bindparams(code1=short_code, code2=code)
    
    news_query = select(News).where(stock_codes_filter).order_by(desc(News.publish_time)).limit(10)
    result = await db.execute(news_query)
    news_list = result.scalars().all()
    
    news_data = [
        {
            "id": n.id,
            "title": n.title,
            "content": n.content[:500] if n.content else "",
            "sentiment_score": n.sentiment_score,
            "publish_time": n.publish_time.isoformat() if n.publish_time else None
        }
        for n in news_list
    ]
    
    # 获取额外上下文
    try:
        debate_context = await stock_data_service.get_debate_context(code)
        akshare_context = debate_context.get("summary", "")
    except Exception as e:
        logger.warning(f"获取财务数据失败: {e}")
        akshare_context = ""
    
    full_context = ""
    if request.context:
        full_context += f"【用户补充】{request.context}\n\n"
    if akshare_context:
        full_context += f"【实时数据】{akshare_context}"
    
    # 创建 LLM provider
    llm_provider = get_llm_provider(
        provider=request.provider,
        model=request.model
    ) if request.provider or request.model else get_llm_provider()
    
    mode = request.mode or "parallel"
    stock_name = request.stock_name or code
    
    language = request.language or "zh"
    
    return StreamingResponse(
        generate_debate_stream(code, stock_name, mode, full_context, news_data, llm_provider, language),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"  # 禁用 nginx 缓冲
        }
    )


# ============ 追问功能 ============

class FollowUpRequest(BaseModel):
    """追问请求"""
    stock_code: str = Field(..., description="股票代码")
    stock_name: Optional[str] = Field(None, description="股票名称")
    question: str = Field(..., description="用户问题")
    target_agent: Optional[str] = Field(None, description="目标角色: bull, bear, manager")
    context: Optional[str] = Field(None, description="之前的辩论摘要")


async def generate_followup_stream(
    stock_code: str,
    stock_name: str,
    question: str,
    target_agent: str,
    context: str,
    llm_provider
) -> AsyncGenerator[str, None]:
    """
    生成追问回复的 SSE 流
    """
    def sse_event(event_type: str, data: Dict) -> str:
        return f"event: {event_type}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"
    
    # 确定回复角色
    agent_config = {
        'bull': {
            'agent': 'BullResearcher',
            'role': '多方辩手',
            'system': '你是一位看多研究员，擅长从积极角度分析股票。回答用户问题时保持乐观但理性的态度。'
        },
        'bear': {
            'agent': 'BearResearcher', 
            'role': '空方辩手',
            'system': '你是一位看空研究员，擅长发现风险。回答用户问题时保持谨慎，重点指出潜在风险。'
        },
        'manager': {
            'agent': 'InvestmentManager',
            'role': '投资经理',
            'system': '你是一位经验丰富的投资经理，擅长综合分析和给出投资建议。回答用户问题时客观、专业。'
        }
    }
    
    config = agent_config.get(target_agent, agent_config['manager'])
    
    try:
        yield sse_event("agent", {
            "agent": config['agent'],
            "role": config['role'],
            "content": "",
            "is_start": True
        })
        
        prompt = f"""你正在参与关于 {stock_name}({stock_code}) 的投资讨论。

之前的讨论背景：
{context[:1500] if context else '暂无'}

用户现在问你：
"{question}"

请以{config['role']}的身份回答（约150-200字）："""

        messages = [
            {"role": "system", "content": config['system']},
            {"role": "user", "content": prompt}
        ]
        
        full_response = ""
        for chunk in llm_provider.stream(messages):
            full_response += chunk
            yield sse_event("agent", {
                "agent": config['agent'],
                "role": config['role'],
                "content": chunk,
                "is_chunk": True
            })
            await asyncio.sleep(0)
        
        yield sse_event("agent", {
            "agent": config['agent'],
            "role": config['role'],
            "content": "",
            "is_end": True
        })
        
        yield sse_event("complete", {"success": True})
        
    except Exception as e:
        logger.error(f"Followup error: {e}", exc_info=True)
        yield sse_event("error", {"message": str(e)})


@router.post("/debate/followup")
async def debate_followup(request: FollowUpRequest):
    """
    辩论追问（SSE）
    
    用户可以在辩论结束后继续提问
    - 默认由投资经理回答
    - 如果问题中包含 @多方 或 @bull，由多方辩手回答
    - 如果问题中包含 @空方 或 @bear，由空方辩手回答
    - 如果问题中包含 @数据专员，则生成搜索计划（不直接回答）
    """
    logger.info(f"🎯 收到追问请求: {request.question[:50]}...")
    
    # 解析目标角色
    question = request.question
    target = request.target_agent or 'manager'
    
    # 1. 检查是否提及数据专员（确认优先模式）
    if '@数据专员' in question or target == 'data_collector':
        logger.info("🔍 检测到数据专员提及，生成搜索计划...")
        
        # 移除提及词
        clean_question = question.replace('@数据专员', '').strip()
        
        # 创建数据专员
        data_collector = create_data_collector()
        
        # 生成计划
        plan = await data_collector.generate_search_plan(
            query=clean_question,
            stock_code=request.stock_code,
            stock_name=request.stock_name or request.stock_code
        )
        
        # 使用 SSE 返回计划事件
        async def generate_plan_stream():
            # Pydantic V2: 使用 model_dump_json() 或 json.dumps(model_dump())
            plan_json = json.dumps(plan.model_dump(), ensure_ascii=False)
            yield f"event: task_plan\ndata: {plan_json}\n\n"
            yield "event: complete\ndata: {\"success\": true}\n\n"
            
        return StreamingResponse(
            generate_plan_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no"
            }
        )

    # 2. 普通追问逻辑
    # 从问题中解析 @ 提及
    if '@多方' in question or '@bull' in question.lower() or '@看多' in question:
        target = 'bull'
        question = question.replace('@多方', '').replace('@bull', '').replace('@Bull', '').replace('@看多', '').strip()
    elif '@空方' in question or '@bear' in question.lower() or '@看空' in question:
        target = 'bear'
        question = question.replace('@空方', '').replace('@bear', '').replace('@Bear', '').replace('@看空', '').strip()
    elif '@经理' in question or '@manager' in question.lower() or '@投资经理' in question:
        target = 'manager'
        question = question.replace('@经理', '').replace('@manager', '').replace('@Manager', '').replace('@投资经理', '').strip()
    
    # 创建 LLM provider
    llm_provider = get_llm_provider()
    
    stock_name = request.stock_name or request.stock_code
    
    return StreamingResponse(
        generate_followup_stream(
            request.stock_code,
            stock_name,
            question,
            target,
            request.context or "",
            llm_provider
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )


# ============ 全局智能体（Meta Agent）============

from app.meta_agent.loop import (
    AGENT_TOOLS_MARKER,
    MAX_CALLS_PER_ROUND,
    MAX_TOOL_ROUNDS,
    build_confirm_payload,
    build_tool_result_content,
    execute_tool_calls,
    extract_agent_tools,
    split_calls_by_level,
    summarize_result,
    validate_tool_calls,
)
from app.meta_agent.followups import build_stock_followups, trace_entry
from app.meta_agent.tools import REGISTRY, ToolContext
from pathlib import Path

class MetaAgentMessage(BaseModel):
    """全局助手对话历史条目"""
    role: str
    content: str


class ConfirmedToolCall(BaseModel):
    """用户在确认卡上已确认执行的单个写工具调用"""
    model_config = {"extra": "forbid"}

    name: str
    arguments: Dict[str, Any] = {}


class MetaAgentChatRequest(BaseModel):
    """全局助手请求：message + 前端上下文快照 + 近期历史"""
    message: str = Field(..., min_length=1, max_length=4000)
    context: Optional[Dict[str, Any]] = None
    history: Optional[List[MetaAgentMessage]] = None
    confirmed_tool_calls: Optional[List[ConfirmedToolCall]] = None


_META_AGENT_SYSTEM = """你是 FinnewsHunter 的全局智能体（Meta Agent），一个 agent-first 金融资讯系统的顶层助手。
你能感知用户当前页面与应用状态（见下方上下文 JSON），并能通过结构化动作直接改变系统：切换界面主题、跳转页面、打开个股分析、修改运行设置。

应用页面：
- / 今日市场情报首页
- /news 新闻流
- /stock 个股搜索
- /stock/:code 个股分析（如 /stock/SH600519）
- /agents 智能体监控
- /tasks 任务管理
- /alpha-mining Alpha 因子挖掘
- /settings 设置

你回复的末尾可以附加一个 agent-actions 代码块来执行动作（最多 3 个），格式：
```agent-actions
[{"type": "set_theme", "mode": "dark"}]
```

可用动作：
- {"type": "navigate", "path": "/settings"} 跳转到应用页面（path 必须是上列页面之一）
- {"type": "open_stock", "code": "SH600519"} 打开个股分析页（代码带 SH/SZ 前缀）
- {"type": "set_theme", "mode": "dark"} 切换界面深浅色（mode 取 light / dark / system，system 表示跟随系统）
- {"type": "update_settings", "patch": {"inference.default_model": "deepseek-v4.1-flash"}} 修改运行设置。patch 的键只能是：
  inference.default_provider（厂商 id）、inference.default_model（模型名）、
  inference.temperature（0~2 的数字）、inference.max_tokens（正整数）、
  debate.default_mode（parallel / realtime_debate / quick_analysis）、
  debate.max_rounds（1~10 的整数）、crawl.auto_refresh_seconds（>=10 的秒数）
- {"type": "reload_page"} 刷新当前页面

你需要查数据时（新闻数量、个股概况、情感、行情、新闻内容等），先用一句话前导说明你要查什么，
然后输出一个 agent-tools 代码块（JSON 数组，每轮最多 3 个调用），输出后停止本轮等待后端回灌结果：
```agent-tools
[{"name": "count_stock_news", "arguments": {"stock_code": "SH600519", "days": 30}}]
```
可用工具清单（含参数 schema）见系统提示中「可用工具」一节；工具名与参数须严格按清单填写。

规则：
- 只有用户明确要求改变状态时才发出动作；闲聊或咨询类问题不要发动作，也不要自动 open_stock 跳转。
- 若本轮工具已经落到一只股票，界面会在回复下方自动给出「打开 K 线与分析」，以及「继续爬取新闻」「分析未分析新闻情感」「拉取价量并分析」。最终回答点明名称和代码即可，不要假装已经打开页面，也不要自己编造按钮。
- 用户要价格、涨跌、K 线或价量时：先 get_realtime_quote；行情为空或用户要走势/量能时再 get_kline（日线前复权）。没有工具结果就不要写价格或成交量。
- 发出动作时，在正文里用一句话说明你将要做什么。
- 没有工具结果支撑的数字不要编造；工具结果为空或不足时，明说「库里暂无足够数据」，可建议用户去哪个页面查看或触发爬取。
- 用户问「最近」时写明时间窗：同时给出近 7 天、近 30 天等对应窗口的数字，不要只报一个不带窗口的数字。
- 名称类问题先用 resolve_stock 落地为代码再查数；上下文 JSON 的 stockCode 是默认标的，缺省参数优先用它。
- 回答简洁，用中文（除非上下文 language 为 en）。
- agent-actions 代码块只能出现在最终回答的末尾；不要把它写在 agent-tools 的同一条消息里（工具轮次的前导语只写纯文本说明，不要带任何代码块），否则该动作不会执行。
- agent-actions 的围栏头必须逐字写 agent-actions，不要用裸围栏或 ```json 围栏，否则动作不会被执行。
- 可用工具中标记 (write) 的工具必须通过 agent-tools 发起；发出后系统会自动展示确认框并暂停本轮，等用户确认后你才会拿到执行结果。需要写操作时直接发出 agent-tools 调用，不要只用正文询问或宣布「需要你确认/我现在发起」——正文询问不会触发确认框，操作不会发生；只有工具结果回灌后，才可在正文中报告已执行的结果。
- 同一轮 agent-tools 可以混合 read 与 write 调用（每轮最多 3 个）：系统会先执行 read，再为 write 弹出确认框。
- 组合请求（同时要求打开页面等 UI 动作和写工具）顺序：先用 agent-tools 发起所需工具（write 工具先走确认），拿到工具结果后的最终回答里再附 agent-actions 执行 UI 动作。
"""

_META_SETTINGS_PATHS = {
    "inference.default_provider",
    "inference.default_model",
    "inference.temperature",
    "inference.max_tokens",
    "debate.default_mode",
    "debate.max_rounds",
    "crawl.auto_refresh_seconds",
}

_META_NAVIGABLE_PREFIXES = ("/news", "/stock", "/agents", "/tasks", "/alpha-mining", "/settings")


def _sanitize_meta_settings_patch(patch: Any) -> Dict[str, Any]:
    """把 {"section.key": value} 扁平 patch 白名单清洗为嵌套 dict。"""
    if not isinstance(patch, dict):
        return {}
    clean: Dict[str, Any] = {}
    for path, value in patch.items():
        if path not in _META_SETTINGS_PATHS:
            continue
        section, key = path.split(".", 1)
        try:
            if path == "inference.temperature":
                value = float(value)
                if not 0 <= value <= 2:
                    continue
            elif path == "inference.max_tokens":
                value = int(value)
                if value <= 0:
                    continue
            elif path == "debate.max_rounds":
                value = int(value)
                if not 1 <= value <= 10:
                    continue
            elif path == "crawl.auto_refresh_seconds":
                value = int(value)
                if value < 10:
                    continue
            elif path == "debate.default_mode":
                if value not in ("parallel", "realtime_debate", "quick_analysis"):
                    continue
            else:  # default_provider / default_model：非空字符串
                value = str(value).strip()
                if not value or len(value) > 80:
                    continue
        except (TypeError, ValueError):
            continue
        clean.setdefault(section, {})[key] = value
    return clean


def _validate_meta_actions(raw: Any) -> List[Dict[str, Any]]:
    if isinstance(raw, dict):
        raw = raw.get("actions", [])
    if not isinstance(raw, list):
        return []
    out: List[Dict[str, Any]] = []
    for item in raw[:3]:
        if not isinstance(item, dict):
            continue
        kind = item.get("type")
        if kind == "navigate":
            path = str(item.get("path", "")).strip()
            if path == "/" or path.startswith(_META_NAVIGABLE_PREFIXES):
                if not path.startswith("//"):
                    out.append({"type": kind, "path": path[:200]})
        elif kind == "open_stock":
            code = str(item.get("code", "")).strip().upper()
            if code and len(code) <= 20:
                out.append({"type": kind, "code": code})
        elif kind == "set_theme":
            mode = item.get("mode")
            if mode in ("light", "dark", "system"):
                out.append({"type": kind, "mode": mode})
        elif kind == "update_settings":
            patch = _sanitize_meta_settings_patch(item.get("patch"))
            if patch:
                out.append({"type": kind, "patch": patch})
        elif kind == "reload_page":
            out.append({"type": kind})
    return out


_KNOWN_ACTION_TYPES = {
    "navigate",
    "open_stock",
    "set_theme",
    "update_settings",
    "reload_page",
}
_AGENT_ACTIONS_MARKER = "```agent-actions"
_FENCED_BLOCK_RE = re.compile(r"```([^\n`]*)\n(.*?)```", re.DOTALL)


def _actions_from_parsed_block(parsed: Any) -> List[Dict[str, Any]]:
    """Return validated actions only when parsed strictly matches the actions shape."""
    if isinstance(parsed, dict):
        items = parsed.get("actions")
    elif isinstance(parsed, list):
        items = parsed
    else:
        return []
    if not isinstance(items, list) or not items:
        return []
    if not all(
        isinstance(item, dict) and item.get("type") in _KNOWN_ACTION_TYPES
        for item in items
    ):
        return []
    return _validate_meta_actions(parsed)


def _extract_actions_tolerant(
    text: str,
) -> tuple[List[Dict[str, Any]], str]:
    """Extract meta actions tolerantly and return (actions, cleaned_text).

    The standard agent-actions marker keeps the legacy behavior (cleaned
    text is everything before the marker). Otherwise, fenced blocks whose
    JSON content strictly matches the actions shape (top-level list, or a
    dict carrying ``actions``, every item a dict whose ``type`` is known)
    and validates to a non-empty action list are treated as action blocks
    and removed from the cleaned text. Ordinary JSON code blocks that do
    not match the shape are left untouched.
    """
    if _AGENT_ACTIONS_MARKER in text:
        before, rest = text.split(_AGENT_ACTIONS_MARKER, 1)
        block = rest.split("```", 1)[0].strip() if "```" in rest else rest.strip()
        try:
            actions = _validate_meta_actions(json.loads(block)) if block else []
        except Exception:
            actions = []
        return actions, before

    actions: List[Dict[str, Any]] = []
    cleaned_parts: List[str] = []
    last_end = 0
    found = False
    for match in _FENCED_BLOCK_RE.finditer(text):
        language = match.group(1).strip()
        if language in ("agent-tools", "agent-actions"):
            continue
        try:
            parsed = json.loads(match.group(2))
        except Exception:
            continue
        block_actions = _actions_from_parsed_block(parsed)
        if not block_actions:
            continue
        actions.extend(block_actions)
        found = True
        cleaned_parts.append(text[last_end : match.start()])
        last_end = match.end()
    if not found:
        return [], text
    cleaned_parts.append(text[last_end:])
    return actions, "".join(cleaned_parts)


_ANNOUNCE_COMPLETED_MARKERS = (
    "已完成",
    "已启动",
    "已执行",
    "执行成功",
    "分析完成",
    "completed",
    "successfully",
)
_ANNOUNCE_INTENT_MARKERS = (
    "现在发起",
    "我来发起",
    "这就发起",
    "即将发起",
    "我来触发",
    "这就触发",
    "马上执行",
    "我来执行",
    "这就执行",
    "需要你确认",
    "请在确认框",
    "确认框里确认",
    "确认框里点确认",
    "now initiating",
    "launching",
    "please confirm",
    "needs your confirmation",
)
_ANNOUNCE_OBJECT_MARKERS = (
    "批量",
    "情感分析",
    "定向爬取",
    "实时爬取",
    "快速分析",
    "爬取",
    "batch",
    "sentiment",
    "crawl",
    "quick analysis",
)


def _looks_like_unexecuted_write_announcement(text: str) -> bool:
    """Return True when text announces a write action without emitting it.

    A completion marker vetoes the match first, so reports of finished
    work never trigger a repair round. Otherwise both an announcement
    marker and an action-object marker must be present.
    """
    lowered = text.lower()
    if any(marker in lowered for marker in _ANNOUNCE_COMPLETED_MARKERS):
        return False
    has_intent = any(marker in lowered for marker in _ANNOUNCE_INTENT_MARKERS)
    has_object = any(marker in lowered for marker in _ANNOUNCE_OBJECT_MARKERS)
    return has_intent and has_object


def _build_meta_tools_catalog(registry: Dict[str, Any]) -> str:
    """Render the tool catalog (name + description + args schema) for the system prompt."""
    lines = []
    for spec in registry.values():
        schema = dict(spec.args_model.model_json_schema())
        schema.pop("$defs", None)
        schema.pop("title", None)
        lines.append(
            f"- {spec.name}（{spec.level}）：{spec.description} "
            f"参数：{json.dumps(schema, ensure_ascii=False)}"
        )
    return "\n".join(lines)


def _strip_fenced_block(text: str, marker: str) -> str:
    """Remove every fenced block introduced by marker, keeping surrounding text."""
    while marker in text:
        before, rest = text.split(marker, 1)
        after = rest.split("```", 1)[1] if "```" in rest else ""
        text = before + after
    return text


async def generate_meta_agent_stream(
    message: str,
    context: Optional[Dict[str, Any]],
    history: Optional[List[MetaAgentMessage]],
    llm_provider,
    *,
    db=None,
    tool_registry=None,
    confirmed_tool_calls=None,
) -> AsyncGenerator[str, None]:
    """全局助手流式回复：agent-tools 工具循环回灌结果，最终回答增量输出，末尾 agent-actions 解析为独立 actions 事件。"""
    def sse_event(event_type: str, data: Dict) -> str:
        return f"event: {event_type}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"

    registry = tool_registry if tool_registry is not None else REGISTRY
    yield sse_event("start", {})

    tools_catalog = _build_meta_tools_catalog(registry)
    system = (
        _META_AGENT_SYSTEM
        + "\n\n可用工具（agent-tools，每轮最多调用 3 个）：\n"
        + tools_catalog
        + "\n\n当前上下文（JSON）：\n"
        + json.dumps(context or {}, ensure_ascii=False)[:3000]
    )
    messages: List[Dict[str, str]] = [{"role": "system", "content": system}]
    for item in (history or [])[-14:]:
        if item.role in ("user", "assistant") and item.content:
            messages.append({"role": item.role, "content": item.content[:2200]})
    messages.append({"role": "user", "content": message})

    ctx = ToolContext(db=db)
    tool_trace: List[Dict[str, Any]] = []

    def followups_sse(pending_calls: Optional[list] = None) -> Optional[str]:
        pending_names: set[str] = set()
        extra: List[Dict[str, Any]] = []
        for call in pending_calls or []:
            name = call.get("name") if isinstance(call, dict) else getattr(call, "name", None)
            if isinstance(name, str):
                pending_names.add(name)
            extra.append(trace_entry(call, {"ok": False, "result": {}}))
        actions = build_stock_followups(
            list(tool_trace) + extra, pending_write_names=pending_names
        )
        if not actions:
            return None
        return sse_event("followups", {"actions": actions})

    repair_used = False
    any_write_executed = False

    if confirmed_tool_calls:
        raw_confirmed: List[Dict[str, Any]] = []
        for item in confirmed_tool_calls:
            if isinstance(item, dict):
                raw_confirmed.append(
                    {"name": item.get("name"), "arguments": item.get("arguments") or {}}
                )
            else:
                raw_confirmed.append(
                    {
                        "name": getattr(item, "name", None),
                        "arguments": getattr(item, "arguments", None) or {},
                    }
                )
        valid_confirmed: List[Any] = []
        rejected_confirmed: List[Dict[str, Any]] = []
        for raw_item in raw_confirmed:
            single_valid, single_rejected = validate_tool_calls([raw_item], registry)
            valid_confirmed.extend(single_valid)
            rejected_confirmed.extend(single_rejected)
        for idx, call in enumerate(valid_confirmed):
            call.id = f"tc-{idx}"
        for call in valid_confirmed:
            yield sse_event(
                "tool_call",
                {
                    "id": call.id,
                    "name": call.name,
                    "arguments": call.arguments,
                    "level": call.level,
                },
            )
        if any(getattr(call, "level", None) == "write" for call in valid_confirmed):
            any_write_executed = True
        confirmed_results = await execute_tool_calls(ctx, valid_confirmed, registry)
        for call, res in zip(valid_confirmed, confirmed_results):
            tool_trace.append(trace_entry(call, res))
            yield sse_event(
                "tool_result",
                {
                    "id": call.id,
                    "name": call.name,
                    "ok": bool(res.get("ok")),
                    "summary": summarize_result(call.name, res),
                },
            )
        rejected_confirmed_results = [
            {
                "id": f"tc-rejected-{idx}",
                "name": item.get("name"),
                "ok": False,
                "error": item.get("error"),
            }
            for idx, item in enumerate(rejected_confirmed)
        ]
        messages.append({"role": "assistant", "content": "用户已确认，工具已执行，结果如下。"})
        messages.append(
            {
                "role": "user",
                "content": "用户已确认执行以下工具，执行结果如下：\n"
                + build_tool_result_content(
                    confirmed_results + rejected_confirmed_results
                )
                + "\n若此前你承诺过在确认完成后打开页面、跳转页面或切换主题等 UI 动作，请在最终回答末尾附上 agent-actions 代码块执行该动作。",
            }
        )

    def collect() -> str:
        return "".join(chunk for chunk in llm_provider.stream(messages))

    final_text = ""
    _ctx_pending = (context or {}).get("pendingUiActions")
    pending_actions: List[Dict[str, Any]] = (
        _validate_meta_actions(_ctx_pending) if isinstance(_ctx_pending, list) else []
    )
    try:
        for round_idx in range(MAX_TOOL_ROUNDS):
            text = collect()
            raw_calls = extract_agent_tools(text)
            if raw_calls is None:
                if (
                    not repair_used
                    and not any_write_executed
                    and round_idx < MAX_TOOL_ROUNDS - 1
                    and _looks_like_unexecuted_write_announcement(text)
                ):
                    repair_used = True
                    repair_actions, _repair_cleaned = _extract_actions_tolerant(text)
                    pending_actions.extend(repair_actions)
                    messages.append({"role": "assistant", "content": text})
                    messages.append(
                        {
                            "role": "user",
                            "content": (
                                "检测到你上一条回复只用正文宣布了写操作，但没有发出 agent-tools 调用，"
                                "该操作不会发生。请立即输出一个 agent-tools 代码块发起对应的写工具调用"
                                "（工具名与参数严格按可用工具清单；write 工具将由系统弹出确认框，"
                                "发出后不要再用正文询问）。如果还有打开页面等 UI 动作需求，"
                                "请留到最终回答末尾的 agent-actions 代码块再写，不要放在本轮。"
                            ),
                        }
                    )
                    continue
                final_text = text
                break
            preamble = text.split(AGENT_TOOLS_MARKER)[0].strip()
            pre_actions, preamble = _extract_actions_tolerant(preamble)
            pending_actions.extend(pre_actions)
            preamble = preamble.strip()
            if preamble:
                yield sse_event("chunk", {"content": preamble + "\n"})
            valid, rejected = validate_tool_calls(
                raw_calls[:MAX_CALLS_PER_ROUND], registry
            )
            if not valid:
                messages.append(
                    {"role": "assistant", "content": preamble or "调用工具"}
                )
                messages.append(
                    {
                        "role": "user",
                        "content": (
                            f"工具调用不合法({rejected})，请修正参数后重新输出 "
                            "agent-tools 块，或直接给出最终回答。"
                        ),
                    }
                )
                continue
            for idx, call in enumerate(valid):
                call.id = f"t{round_idx}-{idx}"
            read_calls, write_calls = split_calls_by_level(valid)
            if write_calls:
                if read_calls:
                    for call in read_calls:
                        yield sse_event(
                            "tool_call",
                            {
                                "id": call.id,
                                "name": call.name,
                                "arguments": call.arguments,
                                "level": call.level,
                            },
                        )
                    if any(getattr(call, "level", None) == "write" for call in read_calls):
                        any_write_executed = True
                    read_results = await execute_tool_calls(ctx, read_calls, registry)
                    for call, res in zip(read_calls, read_results):
                        tool_trace.append(trace_entry(call, res))
                        yield sse_event(
                            "tool_result",
                            {
                                "id": call.id,
                                "name": call.name,
                                "ok": bool(res.get("ok")),
                                "summary": summarize_result(call.name, res),
                            },
                        )
                    rejected_read_results = [
                        {
                            "id": f"t{round_idx}-rejected-{idx}",
                            "name": item.get("name"),
                            "ok": False,
                            "error": item.get("error"),
                        }
                        for idx, item in enumerate(rejected)
                    ]
                    messages.append(
                        {"role": "assistant", "content": preamble or "调用工具"}
                    )
                    messages.append(
                        {
                            "role": "user",
                            "content": build_tool_result_content(
                                read_results + rejected_read_results
                            ),
                        }
                    )
                elif not preamble:
                    yield sse_event(
                        "chunk",
                        {"content": "这一步需要你先确认，我不会自动执行。\n"},
                    )
                yield sse_event(
                    "confirm_required",
                    build_confirm_payload(write_calls, pending_actions),
                )
                followups_event = followups_sse(write_calls)
                if followups_event:
                    yield followups_event
                yield sse_event("complete", {"success": True, "pending_confirm": True})
                return
            for call in valid:
                yield sse_event(
                    "tool_call",
                    {
                        "id": call.id,
                        "name": call.name,
                        "arguments": call.arguments,
                        "level": call.level,
                    },
                )
            if any(getattr(call, "level", None) == "write" for call in valid):
                any_write_executed = True
            results = await execute_tool_calls(ctx, valid, registry)
            for call, res in zip(valid, results):
                tool_trace.append(trace_entry(call, res))
                yield sse_event(
                    "tool_result",
                    {
                        "id": call.id,
                        "name": call.name,
                        "ok": bool(res.get("ok")),
                        "summary": summarize_result(call.name, res),
                    },
                )
            rejected_results = [
                {
                    "id": f"t{round_idx}-rejected-{idx}",
                    "name": item.get("name"),
                    "ok": False,
                    "error": item.get("error"),
                }
                for idx, item in enumerate(rejected)
            ]
            messages.append({"role": "assistant", "content": preamble or "调用工具"})
            messages.append(
                {
                    "role": "user",
                    "content": build_tool_result_content(results + rejected_results),
                }
            )
        else:
            messages.append(
                {
                    "role": "user",
                    "content": "工具轮次已用尽，请立即基于已有结果给出最终回答，不要再调用工具。",
                }
            )
            final_text = collect()

        visible = _strip_fenced_block(final_text, AGENT_TOOLS_MARKER)
        actions, visible = _extract_actions_tolerant(visible)
        if pending_actions:
            merged = _validate_meta_actions(pending_actions + actions)
            deduped: List[Dict[str, Any]] = []
            seen_keys = set()
            for item in merged:
                key = json.dumps(item, sort_keys=True, ensure_ascii=False)
                if key not in seen_keys:
                    seen_keys.add(key)
                    deduped.append(item)
            actions = deduped
        for start in range(0, len(visible), 40):
            yield sse_event("chunk", {"content": visible[start : start + 40]})
            await asyncio.sleep(0)
        if actions:
            yield sse_event("actions", {"actions": actions})
        followups_event = followups_sse()
        if followups_event:
            yield followups_event
        yield sse_event("complete", {"success": True})
    except Exception as e:
        logger.error(f"Meta agent error: {e}", exc_info=True)
        yield sse_event("error", {"message": str(e)})


@router.post("/meta-agent/chat")
async def meta_agent_chat(request: MetaAgentChatRequest, db: AsyncSession = Depends(get_db)):
    """全局助手对话（SSE）：正文以 chunk 下发，工具调用以 tool_call/tool_result 下发，动作以 actions 事件下发。"""
    llm_provider = get_llm_provider()
    return StreamingResponse(
        generate_meta_agent_stream(
            request.message,
            request.context,
            request.history,
            llm_provider,
            db=db,
            confirmed_tool_calls=request.confirmed_tool_calls,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


class MetaFeedbackRequest(BaseModel):
    """Global-agent reply feedback event (rating=None means rating cancelled)."""

    session_id: Optional[str] = Field(None, max_length=64)
    message_id: Optional[str] = Field(None, max_length=64)
    rating: Optional[str] = Field(None, pattern="^(up|down)$")
    text: Optional[str] = Field(None, max_length=2000)
    question: Optional[str] = Field(None, max_length=1000)
    answer: Optional[str] = Field(None, max_length=2000)


_FEEDBACK_PATH = Path(__file__).resolve().parents[3] / ".runtime" / "meta_agent_feedback.jsonl"


@router.post("/meta-agent/feedback")
async def meta_agent_feedback(request: MetaFeedbackRequest):
    """Append one feedback event as a JSON line for later labelling/attribution."""
    record = {
        "ts": datetime.now(timezone.utc).isoformat(),
        "session_id": request.session_id,
        "message_id": request.message_id,
        "rating": request.rating,
        "text": request.text,
        "question": request.question,
        "answer": request.answer,
    }
    # Read the module global at call time so tests can monkeypatch _FEEDBACK_PATH.
    path = _FEEDBACK_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, ensure_ascii=False) + "\n")
    return {"success": True}


@router.post("/search/execute")
async def execute_search(request: SearchExecuteRequest):
    """
    执行确认后的搜索计划（SSE）
    """
    from ...agents.data_collector_v2 import SearchPlan
    
    logger.info(f"🚀 收到搜索执行请求: {request.plan.get('plan_id')}")
    
    try:
        # 反序列化计划
        plan = SearchPlan(**request.plan)
        
        async def generate_search_results():
            yield f"event: phase\ndata: {json.dumps({'phase': 'executing', 'message': '正在执行搜索任务...'}, ensure_ascii=False)}\n\n"
            
            data_collector = create_data_collector()
            
            # 执行计划
            results = await data_collector.execute_search_plan(plan)
            
            # 发送结果事件
            yield f"event: agent\ndata: {json.dumps({'agent': 'DataCollector', 'role': '数据专员', 'content': results.get('summary', ''), 'is_chunk': False}, ensure_ascii=False)}\n\n"
            
            yield f"event: result\ndata: {json.dumps(results, ensure_ascii=False)}\n\n"
            yield "event: complete\ndata: {\"success\": true}\n\n"
            
        return StreamingResponse(
            generate_search_results(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no"
            }
        )
        
    except Exception as e:
        logger.error(f"执行搜索计划失败: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/debate/{debate_id}", response_model=DebateResponse)
async def get_debate_result(debate_id: str):
    """
    获取辩论结果
    
    - **debate_id**: 辩论ID
    """
    if debate_id not in debate_results:
        raise HTTPException(status_code=404, detail="Debate not found")
    
    result = debate_results[debate_id]
    
    return DebateResponse(
        success=result.get("success", False),
        debate_id=debate_id,
        stock_code=result.get("stock_code", ""),
        stock_name=result.get("stock_name"),
        bull_analysis=result.get("bull_analysis"),
        bear_analysis=result.get("bear_analysis"),
        final_decision=result.get("final_decision"),
        trajectory=result.get("trajectory"),
        execution_time=result.get("execution_time")
    )


@router.get("/logs", response_model=List[AgentLogEntry])
async def get_agent_logs(
    limit: int = Query(50, le=200),
    agent_name: Optional[str] = Query(None, description="按智能体名称筛选"),
    status: Optional[str] = Query(None, description="按状态筛选: started, completed, failed")
):
    """
    获取智能体执行日志
    
    - **limit**: 返回数量限制
    - **agent_name**: 按智能体名称筛选
    - **status**: 按状态筛选
    """
    logs = execution_logs.copy()
    
    # 筛选
    if agent_name:
        logs = [log for log in logs if log.get("agent_name") == agent_name]
    if status:
        logs = [log for log in logs if log.get("status") == status]
    
    # 按时间倒序
    logs.sort(key=lambda x: x.get("timestamp", ""), reverse=True)
    
    # 限制数量
    logs = logs[:limit]
    
    return [AgentLogEntry(**log) for log in logs]


@router.get("/metrics", response_model=AgentMetrics)
async def get_agent_metrics():
    """
    获取智能体性能指标
    """
    total = len(execution_logs)
    successful = len([log for log in execution_logs if log.get("status") == "completed"])
    failed = len([log for log in execution_logs if log.get("status") == "failed"])
    
    # 计算平均执行时间
    execution_times = [
        log.get("execution_time", 0) 
        for log in execution_logs 
        if log.get("execution_time") is not None
    ]
    avg_time = sum(execution_times) / len(execution_times) if execution_times else 0
    
    # 按智能体统计
    agent_stats = {}
    for log in execution_logs:
        agent_name = log.get("agent_name", "Unknown")
        if agent_name not in agent_stats:
            agent_stats[agent_name] = {
                "total": 0,
                "successful": 0,
                "failed": 0,
                "avg_time": 0,
                "times": []
            }
        agent_stats[agent_name]["total"] += 1
        if log.get("status") == "completed":
            agent_stats[agent_name]["successful"] += 1
        elif log.get("status") == "failed":
            agent_stats[agent_name]["failed"] += 1
        if log.get("execution_time"):
            agent_stats[agent_name]["times"].append(log["execution_time"])
    
    # 计算每个智能体的平均时间
    for agent_name, stats in agent_stats.items():
        if stats["times"]:
            stats["avg_time"] = sum(stats["times"]) / len(stats["times"])
        del stats["times"]  # 不返回原始时间列表
    
    # 最近活动
    recent_logs = sorted(
        execution_logs, 
        key=lambda x: x.get("timestamp", ""), 
        reverse=True
    )[:10]
    
    recent_activity = [
        {
            "timestamp": log.get("timestamp"),
            "agent_name": log.get("agent_name"),
            "action": log.get("action"),
            "status": log.get("status")
        }
        for log in recent_logs
    ]
    
    return AgentMetrics(
        total_executions=total,
        successful_executions=successful,
        failed_executions=failed,
        avg_execution_time=round(avg_time, 2),
        agent_stats=agent_stats,
        recent_activity=recent_activity
    )


@router.get("/trajectory/{debate_id}", response_model=List[TrajectoryStep])
async def get_debate_trajectory(debate_id: str):
    """
    获取辩论执行轨迹
    
    - **debate_id**: 辩论ID
    """
    if debate_id not in debate_results:
        raise HTTPException(status_code=404, detail="Debate not found")
    
    result = debate_results[debate_id]
    trajectory = result.get("trajectory", [])
    
    steps = []
    for i, step in enumerate(trajectory):
        steps.append(TrajectoryStep(
            step_id=f"{debate_id}_step_{i}",
            step_name=step.get("step", "unknown"),
            timestamp=step.get("timestamp", ""),
            agent_name=step.get("data", {}).get("agent"),
            input_data=None,  # 可以扩展
            output_data=step.get("data"),
            duration=None,
            status="completed"
        ))
    
    return steps


@router.delete("/logs")
async def clear_logs():
    """
    清空执行日志（仅用于开发测试）
    """
    global execution_logs
    count = len(execution_logs)
    execution_logs = []
    return {"message": f"Cleared {count} logs"}


@router.get("/available")
async def get_available_agents():
    """
    获取可用的智能体列表
    """
    return {
        "agents": [
            {
                "name": "NewsAnalyst",
                "role": "金融新闻分析师",
                "description": "分析金融新闻的情感、影响和关键信息",
                "status": "active"
            },
            {
                "name": "BullResearcher",
                "role": "看多研究员",
                "description": "从积极角度分析股票，发现投资机会",
                "status": "active"
            },
            {
                "name": "BearResearcher",
                "role": "看空研究员",
                "description": "从风险角度分析股票，识别潜在问题",
                "status": "active"
            },
            {
                "name": "InvestmentManager",
                "role": "投资经理",
                "description": "综合多方观点，做出投资决策",
                "status": "active"
            },
            {
                "name": "SearchAnalyst",
                "role": "搜索分析师",
                "description": "动态获取数据，支持 AkShare、BochaAI、网页搜索等",
                "status": "active"
            }
        ],
        "workflows": [
            {
                "name": "NewsAnalysisWorkflow",
                "description": "新闻分析工作流：爬取 -> 清洗 -> 情感分析",
                "agents": ["NewsAnalyst"],
                "status": "active"
            },
            {
                "name": "InvestmentDebateWorkflow",
                "description": "投资辩论工作流：Bull vs Bear 多智能体辩论",
                "agents": ["BullResearcher", "BearResearcher", "InvestmentManager"],
                "status": "active"
            }
        ]
    }


# ============ 辩论历史 API ============

class DebateHistoryRequest(BaseModel):
    """保存辩论历史请求"""
    stock_code: str = Field(..., description="股票代码")
    sessions: List[Dict[str, Any]] = Field(..., description="会话列表")


class DebateHistoryResponse(BaseModel):
    """辩论历史响应"""
    success: bool
    stock_code: str
    sessions: List[Dict[str, Any]] = []
    message: Optional[str] = None


@router.get("/debate/history/{stock_code}", response_model=DebateHistoryResponse)
async def get_debate_history(
    stock_code: str,
    limit: int = Query(10, le=50, description="返回会话数量限制"),
    db: AsyncSession = Depends(get_db)
):
    """
    获取股票的辩论历史
    
    - **stock_code**: 股票代码
    - **limit**: 返回数量限制（默认10，最大50）
    """
    from ...models.debate_history import DebateHistory
    
    try:
        # 标准化股票代码
        code = stock_code.upper()
        if not (code.startswith("SH") or code.startswith("SZ")):
            code = f"SH{code}" if code.startswith("6") else f"SZ{code}"
        
        # 查询历史记录
        query = select(DebateHistory).where(
            DebateHistory.stock_code == code
        ).order_by(desc(DebateHistory.updated_at)).limit(limit)
        
        result = await db.execute(query)
        histories = result.scalars().all()
        
        sessions = []
        for h in histories:
            sessions.append({
                "id": h.session_id,
                "stockCode": h.stock_code,
                "stockName": h.stock_name,
                "mode": h.mode,
                "messages": h.messages,
                "createdAt": h.created_at.isoformat() if h.created_at else None,
                "updatedAt": h.updated_at.isoformat() if h.updated_at else None
            })
        
        return DebateHistoryResponse(
            success=True,
            stock_code=code,
            sessions=sessions
        )
        
    except Exception as e:
        logger.error(f"获取辩论历史失败: {e}", exc_info=True)
        return DebateHistoryResponse(
            success=False,
            stock_code=stock_code,
            message=str(e)
        )


@router.post("/debate/history", response_model=DebateHistoryResponse)
async def save_debate_history(
    request: DebateHistoryRequest,
    db: AsyncSession = Depends(get_db)
):
    """
    保存辩论历史
    
    - **stock_code**: 股票代码
    - **sessions**: 会话列表
    """
    from ...models.debate_history import DebateHistory
    
    try:
        # 标准化股票代码
        code = request.stock_code.upper()
        if not (code.startswith("SH") or code.startswith("SZ")):
            code = f"SH{code}" if code.startswith("6") else f"SZ{code}"
        
        saved_count = 0
        
        for session_data in request.sessions:
            session_id = session_data.get("id")
            if not session_id:
                continue
            
            messages = session_data.get("messages", [])
            logger.info(f"📥 Processing session {session_id}: {len(messages)} messages")
            logger.info(f"📥 Message roles: {[m.get('role') for m in messages]}")
            
            # 检查是否已存在
            existing_query = select(DebateHistory).where(
                DebateHistory.session_id == session_id
            )
            existing_result = await db.execute(existing_query)
            existing = existing_result.scalar_one_or_none()
            
            if existing:
                # 更新现有记录
                logger.info(f"📥 Updating existing session, old messages: {len(existing.messages)}, new: {len(messages)}")
                existing.messages = messages
                existing.mode = session_data.get("mode")
                existing.updated_at = datetime.utcnow()
            else:
                # 解析 created_at，确保是 naive datetime（去掉时区信息）
                created_at_str = session_data.get("createdAt")
                if created_at_str:
                    # 处理 ISO 格式字符串，移除末尾的 'Z' 并转换
                    if created_at_str.endswith('Z'):
                        created_at_str = created_at_str[:-1] + '+00:00'
                    parsed_dt = datetime.fromisoformat(created_at_str)
                    # 转换为 naive datetime (去掉时区信息)
                    if parsed_dt.tzinfo is not None:
                        created_at = parsed_dt.replace(tzinfo=None)
                    else:
                        created_at = parsed_dt
                else:
                    created_at = datetime.utcnow()
                
                # 创建新记录
                new_history = DebateHistory(
                    session_id=session_id,
                    stock_code=code,
                    stock_name=session_data.get("stockName"),
                    mode=session_data.get("mode"),
                    messages=session_data.get("messages", []),
                    created_at=created_at,
                    updated_at=datetime.utcnow()
                )
                db.add(new_history)
            
            saved_count += 1
        
        await db.commit()
        
        logger.info(f"保存了 {saved_count} 个辩论会话到数据库")
        
        return DebateHistoryResponse(
            success=True,
            stock_code=code,
            message=f"成功保存 {saved_count} 个会话"
        )
        
    except Exception as e:
        logger.error(f"保存辩论历史失败: {e}", exc_info=True)
        await db.rollback()
        return DebateHistoryResponse(
            success=False,
            stock_code=request.stock_code,
            message=str(e)
        )


@router.delete("/debate/history/{stock_code}")
async def delete_debate_history(
    stock_code: str,
    session_id: Optional[str] = Query(None, description="删除指定会话，不传则删除所有"),
    db: AsyncSession = Depends(get_db)
):
    """
    删除辩论历史
    
    - **stock_code**: 股票代码
    - **session_id**: 会话ID（可选，不传则删除该股票的所有历史）
    """
    from ...models.debate_history import DebateHistory
    from sqlalchemy import delete
    
    try:
        # 标准化股票代码
        code = stock_code.upper()
        if not (code.startswith("SH") or code.startswith("SZ")):
            code = f"SH{code}" if code.startswith("6") else f"SZ{code}"
        
        if session_id:
            # 删除指定会话
            stmt = delete(DebateHistory).where(
                DebateHistory.session_id == session_id
            )
        else:
            # 删除该股票的所有会话
            stmt = delete(DebateHistory).where(
                DebateHistory.stock_code == code
            )
        
        result = await db.execute(stmt)
        await db.commit()
        
        deleted_count = result.rowcount
        
        return {
            "success": True,
            "stock_code": code,
            "deleted_count": deleted_count,
            "message": f"删除了 {deleted_count} 条记录"
        }
        
    except Exception as e:
        logger.error(f"删除辩论历史失败: {e}", exc_info=True)
        await db.rollback()
        return {
            "success": False,
            "stock_code": stock_code,
            "message": str(e)
    }


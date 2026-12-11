---
title: "DeepSeek-R1: 강화학습만으로 추론 능력 끌어올리기"
description: "정답 여부만 보상으로 주는 강화학습(GRPO)으로 긴 사고 과정을 스스로 익히게 한 DeepSeek-R1 정리"
date: 2026-11-27T09:00:00+09:00
author: kyungheee
categories: ["NLP"]
tags: ["llm", "reasoning", "reinforcement-learning"]
paper:
  url: "https://arxiv.org/abs/2501.12948"
  title: "DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning"
  authors: "DeepSeek-AI et al."
  year: 2025
  venue: "Nature 2025"
thumbnail: "./img/deepseek-r1-aime.png"
draft: false
---

DeepSeek-R1은 "어떻게 생각하라"는 예시 없이, **답이 맞았는지만 보상으로 주는 강화학습**으로 언어 모델이 긴 사고 과정(chain of thought)을 스스로 만들게 했다. #reasoning

## 문제

추론을 잘하는 모델을 만들려면 보통 사람이 쓴 단계별 풀이를 대량으로 모아 지도학습(SFT)을 한다. 이런 데이터는 비싸고, 모델의 사고 방식이 사람이 쓴 풀이 형태에 묶인다.

## 방법

### R1-Zero: 지도학습 없이 강화학습만

기반 모델(DeepSeek-V3-Base)에 바로 강화학습을 건다. 보상은 규칙으로만 정한다.

- 정확도 보상: 수학은 최종 답을 정답과 비교하고, 코드는 테스트를 돌려 본다.
- 형식 보상: 생각은 `<think>` … `</think>` 안에 쓰게 한다.

학습 알고리즘은 GRPO(Group Relative Policy Optimization)다. 한 질문 $q$에 답을 $G$개 뽑고, 그룹 안에서 상대적으로 얼마나 잘했는지를 이점(advantage)으로 쓴다. 그래서 PPO와 달리 가치 함수(critic) 모델이 필요 없다.

$$
A_i = \frac{r_i - \operatorname{mean}(r_1, \dots, r_G)}{\operatorname{std}(r_1, \dots, r_G)}
$$

$$
\mathcal{J}(\theta) = \mathbb{E}\left[\frac{1}{G}\sum_{i=1}^{G} \min\!\Big(\rho_i A_i,\ \operatorname{clip}(\rho_i, 1-\varepsilon, 1+\varepsilon) A_i\Big) - \beta\, \mathbb{D}_{\mathrm{KL}}(\pi_\theta \,\|\, \pi_{\mathrm{ref}})\right], \quad \rho_i = \frac{\pi_\theta(o_i \mid q)}{\pi_{\theta_{\mathrm{old}}}(o_i \mid q)}
$$

강화학습만으로 AIME 정확도가 꾸준히 올라, 다수결(cons@16)로는 OpenAI o1-0912 수준까지 갔다.

![R1-Zero 학습 중 AIME 정확도](./img/deepseek-r1-aime.png "논문 Figure 2. 학습 단계에 따른 DeepSeek-R1-Zero 의 AIME 2024 정확도 (출처: DeepSeek-AI, 2025)")

학습이 진행될수록 답변이 길어지고, 중간에 스스로 검산하거나 처음부터 다시 생각하는 행동이 저절로 나타났다(논문의 "aha moment"). 다만 여러 언어가 섞이고 읽기 어려운 문제가 남았다.

![R1-Zero 학습 중 평균 답변 길이](./img/deepseek-r1-length.png "논문 Figure 3. 학습 단계에 따른 평균 답변 길이. 시킨 적 없이 생각이 점점 길어진다 (출처: DeepSeek-AI, 2025)")

### R1: 읽기 좋게 다듬는 4단계

1. **콜드 스타트**: 읽기 좋은 긴 풀이 수천 개로 먼저 지도학습한다.
2. **추론 강화학습**: R1-Zero처럼 학습하되, 생각을 한 언어로 쓰도록 언어 일관성 보상을 더한다.
3. **거절 샘플링 + 지도학습**: 2단계 모델로 풀이를 많이 뽑아 맞은 것만 남기고(약 60만 개), 글쓰기·질의응답 같은 일반 데이터(약 20만 개)와 섞어 다시 지도학습한다.
4. **전체 강화학습**: 추론 과제는 규칙 보상, 일반 과제는 선호 보상 모델로 한 번 더 강화학습한다.

### 증류

R1이 만든 풀이 약 80만 개로 작은 모델(Qwen·Llama 1.5B~70B)을 지도학습만 했다. 작은 모델에 직접 강화학습을 하는 것보다 큰 모델의 풀이를 따라 배우는 쪽이 더 좋았다.

## 논문 결과

- AIME 2024 pass@1: R1-Zero 71.0% (다수결 86.7%), R1 79.8%
- MATH-500 pass@1: R1 97.3%
- 증류한 작은 모델도 같은 크기의 기존 모델보다 수학·코드 점수가 크게 높았다.

## 구현 메모

GRPO의 이점 계산은 그룹 단위 표준화만 하면 된다.

```python
import torch

def grpo_advantages(rewards: torch.Tensor, eps: float = 1e-6) -> torch.Tensor:
    """rewards: (질문 수, G) → 같은 질문의 답끼리 표준화한 이점"""
    mean = rewards.mean(dim=1, keepdim=True)
    std = rewards.std(dim=1, keepdim=True)
    return (rewards - mean) / (std + eps)
```

## 정리

- 정답을 확인할 수 있는 과제라면, 규칙 보상과 강화학습만으로도 긴 추론이 생긴다.
- 사람이 읽기 좋은 모델로 만들려면 소량의 콜드 스타트 데이터와 여러 단계 학습이 필요하다.
- 작은 모델은 직접 강화학습보다 큰 추론 모델의 풀이로 증류하는 편이 효율적이다.

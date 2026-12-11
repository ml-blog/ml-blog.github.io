---
title: "RGPE: 지난 과제의 GP들을 순위로 섞어 베이지안 최적화 빠르게 하기"
description: "과거 과제마다 GP를 따로 두고, 새 과제의 관측을 얼마나 잘 순서 매기는지로 가중치를 정해 섞는 RGPE 정리"
date: 2026-11-20T09:00:00+09:00
author: kyungheee
categories: ["Bayesian Optimization"]
tags: ["gaussian-process", "transfer-learning"]
paper:
  url: "https://arxiv.org/abs/1802.02219"
  title: "Practical Transfer Learning for Bayesian Optimization"
  authors: "Feurer et al."
  year: 2018
thumbnail: "./img/rgpe-rank.png"
draft: false
---

[HyperBO](/blog/hyperbo/)가 관련 과제들로 GP 사전분포 하나를 학습한다면, RGPE(Ranking-Weighted Gaussian Process Ensemble)는 **과제마다 GP를 따로 두고 섞는다**. 섞는 비율은 각 GP가 새 과제의 관측을 얼마나 **올바른 순서**로 맞히는지로 정한다. #hyperparameter-tuning

## 문제

같은 모델을 여러 데이터셋에 튜닝한 기록이 있으면, 새 데이터셋 튜닝을 처음부터 할 필요가 없다. 그런데 과제마다 성능 값의 크기(스케일)가 달라서 값을 그대로 합치기 어렵고, 과제 수와 관측 수가 늘면 하나의 큰 GP로 묶는 방법은 계산이 무거워진다.

## 방법

과거 과제 $t = 1, \dots, T$마다 GP $f_t$를 따로 학습해 두고, 새 과제의 관측 $D = \{(x_i, y_i)\}_{i=1}^{n}$으로 GP $f_{T+1}$을 학습한다. 예측은 가중합이다.

$$
\bar f(x) = \sum_{t=1}^{T+1} w_t f_t(x), \qquad \bar\mu(x) = \sum_t w_t \mu_t(x), \quad \bar\sigma^2(x) = \sum_t w_t^2 \sigma_t^2(x)
$$

### 가중치: 순위 손실

값의 크기가 아니라 **순서**를 본다. 모델 $f_t$가 새 과제의 관측 쌍 중 순서를 몇 개나 틀리는지 센다.

$$
\mathcal{L}(f_t, D) = \sum_{j=1}^{n} \sum_{k=1}^{n} \mathbb{1}\big[(f_t(x_j) < f_t(x_k)) \oplus (y_j < y_k)\big]
$$

- 각 모델의 사후분포에서 함수 값을 여러 번 뽑아(샘플 $S$개) 손실을 구한다.
- 샘플마다 손실이 가장 작은 모델에 표를 주고, 득표 비율을 가중치 $w_t$로 쓴다.
- 새 과제 모델 $f_{T+1}$은 자기가 학습한 점을 외우고 있으니, 남겨 두고 예측(leave-one-out)한 값으로 손실을 잰다.

순서만 보니 과제마다 스케일이 달라도 문제없다. 과제마다 GP가 따로라 계산도 과제 수에 비례해 늘어날 뿐이다.

### 가중치 희석 막기

과거 모델이 많으면 쓸모없는 모델들이 조금씩 가중치를 나눠 가져 새 과제 모델의 몫이 줄어든다. 그래서 어떤 과거 모델의 손실 중앙값이 새 과제 모델 손실의 95번째 백분위수보다 크면 그 모델의 가중치를 0으로 둔다.

관측이 적을 때는 과거 모델에 기대다가, 관측이 쌓일수록 새 과제 모델(1번)의 가중치가 1에 가까워진다.

![반복에 따른 모델 가중치 변화](./img/rgpe-weights.png "논문 Figure 2 (위). NN 벤치마크에서 반복에 따른 가중치. 새 과제 모델(1)이 점점 가중치를 가져간다 (출처: Feurer et al., 2018)")

획득 함수는 섞은 $\bar\mu, \bar\sigma$로 보통처럼 계산한다(예: Expected Improvement).

## 논문 결과

![모든 벤치마크 평균 순위](./img/rgpe-rank.png "논문 Figure 1 (위). 모든 벤치마크의 평균 순위 (낮을수록 좋음). RGPE(4)가 전이 없는 GP(1)·무작위(2)보다 일찍부터 앞선다 (출처: Feurer et al., 2018)")

- 하이퍼파라미터 최적화 벤치마크와 합성 함수에서, 전이 없이 시작한 GP보다 적은 반복으로 좋은 설정을 찾았다.
- 관련 없는 과제가 섞여 있어도 가중치가 그 모델을 거의 쓰지 않아 성능이 크게 떨어지지 않았다.

## 구현 메모

순위 손실과 득표 가중치는 샘플만 있으면 간단하다.

```python
import numpy as np

def ranking_loss(f: np.ndarray, y: np.ndarray) -> int:
    """f, y: (n,) 예측값과 관측값 → 순서가 틀린 쌍의 수"""
    return int(np.sum((f[:, None] < f[None, :]) ^ (y[:, None] < y[None, :])))

def rgpe_weights(samples: list[np.ndarray], y: np.ndarray) -> np.ndarray:
    """samples[t]: (S, n) 모델 t 의 사후 샘플 (마지막 모델은 leave-one-out 샘플)"""
    T1, S = len(samples), samples[0].shape[0]
    losses = np.array([[ranking_loss(samples[t][s], y) for s in range(S)] for t in range(T1)])
    # 가중치 희석 막기: 새 과제 모델보다 확실히 나쁜 과거 모델은 뺀다
    keep = np.median(losses, axis=1) <= np.percentile(losses[-1], 95)
    keep[-1] = True
    losses[~keep] = np.iinfo(losses.dtype).max
    best = losses.argmin(axis=0)  # 샘플마다 가장 순서를 잘 맞힌 모델
    return np.bincount(best, minlength=T1) / S
```

## 정리

- 과거 과제의 GP를 버리지 않고 그대로 두고, 새 관측에 대한 순위 정확도로 섞는다.
- 순서만 보니 과제 간 스케일 차이에 강하고, 과제 수가 늘어도 계산이 가볍다.
- 학습할 파라미터가 따로 없어 기존 BO 코드에 붙이기 쉽다. HyperBO처럼 사전분포를 학습하는 방법과 비교해 볼 만하다.

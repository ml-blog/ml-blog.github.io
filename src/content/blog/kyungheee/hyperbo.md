---
title: "HyperBO: 비슷한 과제로 GP 사전분포를 미리 학습하기"
description: "여러 관련 과제의 데이터로 GP 평균·커널을 사전학습해 베이지안 최적화를 빠르게 만드는 HyperBO 정리"
date: 2026-12-05T00:00:00+09:00
author: kyungheee
categories: ["Bayesian Optimization"]
tags: ["gaussian-process", "transfer-learning"]
paper:
  title: "Pre-trained Gaussian Processes for Bayesian Optimization"
  authors: "Wang et al."
  year: 2024
  venue: "JMLR 2024"
  url: "https://arxiv.org/abs/2109.08215"
draft: false
---

베이지안 최적화(BO)의 성능은 GP 사전분포를 얼마나 잘 정하느냐에 달려 있다. HyperBO는 이 사전분포를 사람이 고르지 않고, **비슷한 과제들의 데이터로 미리 학습**한다. #hyperparameter-tuning

## 문제

딥러닝 하이퍼파라미터 튜닝에서 "학습률이 이 정도면 오차가 이렇게 변한다" 같은 지식은 GP의 평균 함수와 커널로 표현해야 한다. 그런데 이를 손으로 정하기는 어렵다. 그래서 보통 평균 0, 기본 커널 같은 막연한 사전분포로 시작하고, 관측이 쌓일 때까지 탐색을 낭비한다.

반면 실제로는 비슷한 튜닝 기록이 이미 많다. 같은 모델을 다른 데이터셋에, 같은 데이터셋을 다른 모델에 튜닝한 결과가 그것이다.

## 방법

관련 과제 $f_1, \dots, f_N$이 모두 같은 (모르는) GP에서 나왔다고 가정하고, 그 GP의 평균 $\mu$, 커널 $k$, 잡음 $\sigma^2$을 데이터로 추정한다.

$$
f_i \sim \mathcal{GP}(\mu, k), \qquad \hat\mu, \hat k = \arg\min_{\mu, k} \; \mathcal{L}(\mu, k;\, D_1, \dots, D_N)
$$

손실 $\mathcal{L}$은 두 가지다.

- **EKL**: 모든 과제가 같은 입력점에서 관측됐을 때(matching inputs) 쓴다. 데이터로 추정한 "진짜" GP와 모델 GP 사이의 KL 발산을 줄인다.
- **NLL**: 과제마다 관측 위치가 달라도 쓸 수 있다. 과제별 음의 로그 주변우도를 모두 더해 줄인다.

평균 함수는 신경망으로, 커널은 입력을 인코딩한 뒤 정의한다. 새 과제가 오면 학습된 $\mathcal{GP}(\hat\mu, \hat k)$를 사전분포로 두고 평소처럼 BO를 돌린다.

![관련 과제들로 사전분포 학습](/images/posts/hyperbo-pretrain.svg)

> 위 그림들은 논문 그림이 아니라, 아이디어를 1차원 장난감 문제로 직접 재현한 것이다. 회색 선 20개가 관련 과제이고, 초록 선이 학습된 평균, 띠가 학습된 커널의 폭이다.

## 왜 빨라지나

같은 관측 3개를 줘도, 사전학습된 사전분포는 "좋은 영역이 대략 어디쯤"인지 이미 알고 있다. 기본 사전분포는 관측 사이를 거의 모르는 상태로 남는다.

![새 과제에서 관측 3개 뒤 사후분포](/images/posts/hyperbo-posterior.svg)

처음 보는 과제 40개에 EI로 BO를 돌려 보면 차이가 분명하다. 장난감 문제에서 사전학습된 사전분포는 2번째 시도에서 평균 후회(regret)가 0.05 근처로 떨어졌고, 기본 사전분포는 같은 수준까지 6번이 걸렸다.

![BO 반복에 따른 단순 후회](/images/posts/hyperbo-regret.svg)

## 논문 결과

- 새로 공개한 하이퍼파라미터 튜닝 벤치마크 **PD1**(최신 딥러닝 모델 수만 개 설정)에서, 경쟁 방법보다 **최소 3배** 효율적으로 좋은 하이퍼파라미터를 찾았다.
- 기존 다중 과제 BO 벤치마크(HPO-B)에서는 최소 10배 빨랐다고 보고한다.
- 이론적으로도, 진짜 사전분포를 안다고 가정하지 않고 사후 예측의 오차 한계와 0에 가까운 후회를 보였다.

## 구현 메모

장난감 재현에서 사전학습은 이 정도면 충분했다. 과제들이 같은 그리드에서 관측됐으므로 평균은 과제 평균, 커널은 잔차의 NLL을 최소화하는 길이척도·크기다.

```python
mu_hat = train.mean(0)          # (과제 수, 그리드) → 그리드별 평균
R = train - mu_hat

def nll(ell, amp):
    K = rbf(X, X, ell, amp) + 1e-4 * np.eye(len(X))
    L = np.linalg.cholesky(K)
    a = np.linalg.solve(L, R.T)
    return 0.5 * (a**2).sum() + len(R) * np.log(np.diag(L)).sum()

ell_hat, amp_hat = min(grid, key=lambda p: nll(*p))  # 진짜 값 (0.08, 0.04)을 그대로 찾음
```

## 정리

- 핵심은 "사전분포도 데이터로 학습할 수 있다"는 것이다. BO를 메타러닝 문제로 바꾼 셈이다.
- 관련 과제가 정말 같은 분포에서 나왔다는 가정이 깨지면, 잘못 학습된 사전분포가 오히려 탐색을 방해할 수 있다. 과제 간 유사도를 어떻게 확인할지가 실무에서 관건이다.
- 튜닝 기록이 쌓이는 팀이라면 바로 써 볼 만하다. 지난 실험 로그가 다음 튜닝의 사전분포가 된다.

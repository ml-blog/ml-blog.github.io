---
title: "A Language-Guided Bayesian Optimization for Efficient LoRA Hyperparameter Search"
date: 2026-12-14T15:03:22+09:00
author: minwook-kwon
categories: ["Optimization"]
tags: ["lora", "hyperparameter-search", "bayesian-optimization"]
paper:
  url: "https://arxiv.org/abs/2602.11171"
  title: "A Language-Guided Bayesian Optimization for Efficient LoRA Hyperparameter Search"
  authors: "Seong-Eun, Baek, et al."
  year: 2026
  venue: "ICML2026"
draft: true
---

## Abstract
Fine-tuning Large Language Models (LLMs) with Low-Rank Adaptation (LoRA) offers a resourceefficient way to personalize or specialize. However, LoRA is highly sensitive to hyperparameter choices, and exhaustive hyperparameter search is computationally expensive. To address this, we propose a Bayesian Optimization (BO) framework that leverages the domain knowledge of pretrained LLMs to efficiently search for LoRA hyperparameters. Our approach repurposes a pretrained LLM as a discrete-to-continuous mapping module to link hyperparameters and their domain knowledge to a continuous vector space, where BO is conducted. We design and control the mapping via language prompting, providing a domainaware textual prompt that describes the relationships among hyperparameters and their respective roles. This allows us to explicitly inject domain knowledge about LoRA into the LLM in natural language. We also introduce an additional learnable token to capture residual information that is difficult to describe linguistically in the prompt. This aids BO to sample more high-performing hyperparameters. In addition, by leveraging the strong correlation observed between the performance obtained from full and subset training datasets in LoRA training regimes, we introduce proxy training and evaluation using a data subset. This significantly improves the efficiency of our method. We demonstrate that our hyperparameter, discovered with only about 30 iterations, achieves more than 20% performance improvement over standard hyperparameters found from about 45,000 combinations. Project page: https:// baekseongeun.github.io/lora-bo/

# Duc in Altum — Acompanhamento da Vida Espiritual

Aplicativo web responsivo (PWA) com persistência segura na nuvem (**Supabase Postgres + Auth + RLS**) para acompanhar o progresso diário, semanal e mensal do seu plano de vida espiritual.

## Funcionalidades

- **Armazenamento seguro na nuvem (Supabase)**:
  - Autenticação individual por e-mail e senha.
  - Dados gravados em banco de dados **PostgreSQL** com **Row Level Security (RLS)** — cada usuário acessa exclusivamente os próprios registros.
  - **Cache offline + fila automática de sincronização**: se você estiver sem internet no momento, as marcações são salvas localmente e enviadas automaticamente para a nuvem assim que a conexão voltar.
  - Migração automática caso você comece no modo local e conecte sua conta depois.
  - Exportação e importação de backup manual em JSON.
- **3 objetivos iniciais**:
  1. **Leitura Espiritual**
  2. **Oração Mental (Manhã)**
  3. **Oração Mental (Tarde/Noite)**
  *(Editáveis e expansíveis no menu de Perfil & Configurações.)*
- **Pontuação diária (0 a 3 estrelas)**: marque ao final do dia as práticas cumpridas e adicione, se desejar, uma breve nota ou propósito.
- **Nota semanal (0 a 10)**: cálculo proporcional ao máximo da semana (com 3 práticas: 21 estrelas → `estrelas ÷ 2,1`), sempre arredondado para o inteiro acima (teto em 10).
- **Nota mensal (0 a 10)**: cálculo proporcional ao total de estrelas possíveis no mês, sempre arredondado para o inteiro acima, com calendário visual de estrelas e indicador de ritmo no mês atual.
- **Gráficos de evolução**:
  - Evolução individual em **cada ponto** (últimas 8 semanas ou últimos 6 meses), com filtro por prática, sequência de dias e tendência.
  - Evolução da **nota geral (0 a 10)** semanal e mensal.
- **Modo Claro ("Pergaminho") e Modo Escuro ("Vigília")**.

## Como usar

1. **Abrir direto no navegador**: dê um duplo clique em `index.html`.
2. **Rodar localmente com servidor (recomendado para instalar como PWA)**:
   ```powershell
   python -m http.server 8080
   ```
   Depois abra `http://localhost:8080` no navegador.
3. **Compartilhar com outras pessoas**: hospede esta pasta gratuitamente no GitHub Pages, Netlify ou Vercel — cada pessoa pode criar sua própria conta isolada e acompanhar seu plano de vida pelo celular ou computador.

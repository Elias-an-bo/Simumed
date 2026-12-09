// Função agendada da Netlify: chama a rotina diária do Plano de Manutenção todo dia às 07h de Brasília (10h UTC).
export default async () => fetch(`${process.env.URL}/api/interno/rotina`, { method: "POST", headers: { authorization: `Bearer ${process.env.ROTINA_SECRET}` } });

export const config = { schedule: "0 10 * * *" };

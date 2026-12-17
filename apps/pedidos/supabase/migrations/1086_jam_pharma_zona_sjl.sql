-- 1086 — San Juan de Lurigancho se libera para JAM Pharma.
--
-- Era el último distrito grande de Lima Este que seguía vetado. La 1079 lo
-- había dejado afuera porque, mirado desde la zona de Romina Chamochumbi,
-- figuraba con un solo cliente; visto sobre toda la cartera son 200
-- clientes con distrito SJL, 44 de ellos con una dirección de entrega
-- apuntando al ubigeo 150132, que es la que el veto realmente mira
-- (`customer_addresses.ubigeo`). Son esos 44 los que hoy no pueden recibir
-- los 72 productos activos de JAM Pharma.
--
-- Ojo con el parecido: SJL es 150132, San Juan de Miraflores es 150133 y
-- ya se había liberado en la 1079. Son distritos distintos.
--
-- Mismo criterio que la 1069 y la 1079: se borra la fila del veto en vez
-- de marcarla. `territorio_vetado` es la lista de lo prohibido, y una fila
-- «vetada pero no» sería una contradicción esperando a que alguien la lea
-- mal.
delete from pedidos.territorio_vetado
where supplier_id = (select id from pedidos.suppliers where nombre = 'JAM Pharma')
  and codigo_inei = '150132';

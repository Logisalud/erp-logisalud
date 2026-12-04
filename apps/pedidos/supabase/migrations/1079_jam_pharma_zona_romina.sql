-- 1079 — Villa María del Triunfo y San Juan de Miraflores se liberan para
-- JAM Pharma.
--
-- Los dos son de la zona de Romina Chamochumbi (ZONA 08) y son, después de
-- Villa El Salvador, sus dos distritos más grandes: 103 y 122 clientes.
-- Villa El Salvador ya se había liberado en la migración 1069, así que con
-- estos dos quedan libres los tres grandes de su zona — 349 clientes en
-- total.
--
-- San Juan de Miraflores no estaba en el pedido original (eran «villa
-- maria y villa el salvador»): apareció al mirar qué distritos de la zona
-- seguían vetados, y resultó ser el más grande de los que quedaban. Se
-- liberó con el visto bueno del usuario.
--
-- Mismo criterio que la 1069: se borra la fila del veto en vez de
-- marcarla. `territorio_vetado` es la lista de lo prohibido, y una fila
-- «vetada pero no» sería una contradicción esperando a que alguien la lea
-- mal.
--
-- Le siguen vetados tres distritos chicos de la zona: Salas (8 clientes),
-- San Juan de Lurigancho (1) y Barranco (1).
delete from pedidos.territorio_vetado
where supplier_id = (select id from pedidos.suppliers where nombre = 'JAM Pharma')
  and codigo_inei in ('150143', '150133');

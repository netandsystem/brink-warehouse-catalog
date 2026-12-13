CREATE TABLE dbo.SAPROD (
    CodProd varchar(15) PRIMARY KEY,
    Descrip varchar(80) NULL,
    Activo smallint NOT NULL
);
CREATE TABLE dbo.SAEXIS (
    CodProd varchar(15) NOT NULL,
    CodUbic varchar(10) NOT NULL,
    Existen decimal(28,3) NOT NULL,
    PRIMARY KEY (CodProd, CodUbic)
);
INSERT dbo.SAPROD VALUES
    ('A01', 'Llave de prueba', 1),
    ('B02', 'Martillo de prueba', 1),
    ('C03', 'Producto inactivo', 0);
INSERT dbo.SAEXIS VALUES
    ('A01', '01', -6.125),
    ('A01', '02', 100),
    ('B02', '02', 200),
    ('C03', '01', 50);

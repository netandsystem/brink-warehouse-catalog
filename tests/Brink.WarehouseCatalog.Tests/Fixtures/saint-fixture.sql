CREATE TABLE dbo.SAPROD (
    CodProd varchar(15) PRIMARY KEY,
    Descrip varchar(80) NULL,
    Descrip2 varchar(80) NULL,
    Marca varchar(20) NULL,
    Activo smallint NOT NULL
);
CREATE TABLE dbo.SAEXIS (
    CodProd varchar(15) NOT NULL,
    CodUbic varchar(10) NOT NULL,
    Existen decimal(28,3) NOT NULL,
    PRIMARY KEY (CodProd, CodUbic)
);
CREATE TABLE dbo.SAPROD_01 (
    CodProd varchar(15) PRIMARY KEY,
    Cant decimal(28,3) NULL,
    CantB decimal(28,3) NULL,
    disponible int NULL
);
INSERT dbo.SAPROD VALUES
    ('A01', 'Llave de prueba', '  Acero cromado  ', '  Brink  ', 1),
    ('B02', 'Martillo de prueba', NULL, NULL, 1),
    ('C03', 'Producto inactivo', NULL, 'Otra', 0);
INSERT dbo.SAPROD_01 VALUES ('A01', 4.750, 0, 1);
INSERT dbo.SAEXIS VALUES
    ('A01', '01', -6.125),
    ('A01', '02', 100),
    ('B02', '02', 200),
    ('C03', '01', 50);

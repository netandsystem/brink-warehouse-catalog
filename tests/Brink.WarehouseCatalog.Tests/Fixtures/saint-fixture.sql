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

CREATE TABLE dbo.SAFACT (
    TipoFac varchar(1) NOT NULL,
    NumeroD varchar(20) NOT NULL,
    FechaE datetime NOT NULL,
    CodClie varchar(15) NULL,
    Descrip varchar(60) NULL,
    CodVend varchar(10) NULL,
    PRIMARY KEY (TipoFac, NumeroD)
);
CREATE TABLE dbo.SAITEMFAC (
    TipoFac varchar(1) NOT NULL,
    NumeroD varchar(20) NOT NULL,
    NroLinea int NOT NULL,
    CodItem varchar(15) NOT NULL,
    Descrip1 varchar(40) NULL,
    CodUbic varchar(10) NOT NULL,
    CodVend varchar(10) NULL,
    Cantidad decimal(28,4) NOT NULL,
    PRIMARY KEY (TipoFac, NumeroD, NroLinea)
);
CREATE TABLE dbo.SACOMP (
    TipoCom varchar(1) NOT NULL,
    NumeroD varchar(20) NOT NULL,
    FechaE datetime NOT NULL,
    CodProv varchar(15) NULL,
    Descrip varchar(60) NULL,
    PRIMARY KEY (TipoCom, NumeroD)
);
CREATE TABLE dbo.SAITEMCOM (
    TipoCom varchar(1) NOT NULL,
    NumeroD varchar(20) NOT NULL,
    NroLinea int NOT NULL,
    CodItem varchar(15) NOT NULL,
    Descrip1 varchar(40) NULL,
    CodUbic varchar(10) NOT NULL,
    Cantidad decimal(28,4) NOT NULL,
    PRIMARY KEY (TipoCom, NumeroD, NroLinea)
);
CREATE TABLE dbo.SAOPEI (
    TipoOpI varchar(1) NOT NULL,
    NumeroD varchar(20) NOT NULL,
    FechaE datetime NOT NULL,
    Autori varchar(40) NULL,
    UsoMat varchar(40) NULL,
    PRIMARY KEY (TipoOpI, NumeroD)
);
CREATE TABLE dbo.SAITEMOPI (
    TipoOpI varchar(1) NOT NULL,
    NumeroD varchar(20) NOT NULL,
    NroLinea int NOT NULL,
    CodItem varchar(15) NOT NULL,
    Descrip1 varchar(40) NULL,
    CodUbic varchar(10) NOT NULL,
    Cantidad decimal(28,4) NOT NULL,
    Signo smallint NULL,
    PRIMARY KEY (TipoOpI, NumeroD, NroLinea)
);

INSERT dbo.SAFACT VALUES
    ('A', '00001001', '2026-11-20', '10001', 'FERRETERIA UNO C.A.', '183'),
    ('B', '00002001', '2026-11-21', '10001', 'FERRETERIA UNO C.A.', '183'),
    ('C', '00003001', '2026-11-22', '10001', 'NOTA ENTREGA IGNORADA', '183');
INSERT dbo.SAITEMFAC VALUES
    ('A', '00001001', 1, 'A01', 'Llave de prueba', '01', '183', 5),
    ('B', '00002001', 1, 'A01', 'Llave de prueba', '01', '183', 2),
    ('C', '00003001', 1, 'A01', 'Llave de prueba', '01', '183', 9);
INSERT dbo.SACOMP (TipoCom, NumeroD, FechaE, CodProv, Descrip) VALUES
    ('H', 'COMP-1', '2026-11-18', 'P01', 'PROVEEDOR CENTRAL'),
    ('I', 'DEVC-1', '2026-11-19', 'P01', 'PROVEEDOR CENTRAL');
INSERT dbo.SAITEMCOM VALUES
    ('H', 'COMP-1', 1, 'A01', 'Llave de prueba', '01', 20),
    ('I', 'DEVC-1', 1, 'A01', 'Llave de prueba', '01', 3);
INSERT dbo.SAOPEI VALUES
    ('O', 'CAR-1', '2026-11-15', 'CARGO INICIAL', NULL),
    ('P', 'DES-1', '2026-11-16', 'REMATE', NULL),
    ('Q', 'AJU-1', '2026-11-17', 'AJUSTE CONTEO', NULL);
INSERT dbo.SAITEMOPI VALUES
    ('O', 'CAR-1', 1, 'A01', 'Llave de prueba', '01', 10, 1),
    ('P', 'DES-1', 1, 'A01', 'Llave de prueba', '01', 4, -1),
    ('Q', 'AJU-1', 1, 'A01', 'Llave de prueba', '01', 2, -1);
